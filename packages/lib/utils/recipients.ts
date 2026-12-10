import { isSignatureFieldType } from '@documenso/prisma/guards/is-signature-field';
import type { Envelope, Field, Recipient } from '@prisma/client';
import { EnvelopeType, RecipientRole, SigningStatus } from '@prisma/client';
import { isDeepEqual } from 'remeda';

import { NEXT_PUBLIC_WEBAPP_URL } from '../constants/app';
import { DIRECT_TEMPLATE_RECIPIENT_EMAIL } from '../constants/direct-templates';
import { isTemplateRecipientEmailPlaceholder } from '../constants/template-placeholders';
import { AppError, AppErrorCode } from '../errors/app-error';
import type { TEditorEnvelope } from '../types/envelope-editor';
import { type TRecipientLite, ZRecipientIdentifierRequestSchema } from '../types/recipient';
import type { TRecipientIdentifier, TRecipientIdentifierType } from '../types/recipient-identifier';
import { extractLegacyIds } from '../universal/id';
import { extractDocumentAuthMethods } from './document-auth';
import { zEmail } from './zod';

// signingOrder isn't required when submitting the recipient form (Zod: z.number().optional())
type RecipientWithSigningOrder = Pick<Recipient, 'role'> & PositionedRecipient;

export const isCcRecipient = (recipient: Pick<Recipient, 'role'>) => {
  return recipient.role === RecipientRole.CC;
};

/**
 * Recipients sharing an explicit signing order form a step and may act in
 * parallel. A recipient without one (legacy rows predating automatic
 * numbering) never shares a step: unordered recipients sort after every
 * numbered recipient and among themselves by id, matching how the server has
 * always processed them (`ORDER BY signingOrder NULLS LAST, id`).
 */
export type PositionedRecipient = {
  id?: number | null;
  signingOrder?: number | null;
};

export const hasSigningOrder = (recipient: PositionedRecipient): recipient is { signingOrder: number } =>
  typeof recipient.signingOrder === 'number';

const hasPersistedId = (recipient: PositionedRecipient): recipient is { id: number } =>
  typeof recipient.id === 'number';

/**
 * Unsaved (id-less) unordered recipients sort last, in input order.
 */
export const compareRecipientSigningPosition = (a: PositionedRecipient, b: PositionedRecipient): number => {
  const aIsNumbered = hasSigningOrder(a);
  const bIsNumbered = hasSigningOrder(b);

  if (aIsNumbered && bIsNumbered) {
    return a.signingOrder - b.signingOrder;
  }

  if (aIsNumbered !== bIsNumbered) {
    return aIsNumbered ? -1 : 1;
  }

  const aHasId = hasPersistedId(a);
  const bHasId = hasPersistedId(b);

  if (aHasId && bHasId) {
    return a.id - b.id;
  }

  if (aHasId !== bHasId) {
    return aHasId ? -1 : 1;
  }

  return 0;
};

export const sortRecipientsBySigningPosition = <T extends PositionedRecipient>(recipients: T[]): T[] =>
  [...recipients].sort(compareRecipientSigningPosition);

export const isSameSigningStep = (a: PositionedRecipient, b: PositionedRecipient): boolean =>
  hasSigningOrder(a) && hasSigningOrder(b) && a.signingOrder === b.signingOrder;

/**
 * Whether `recipient` must act before `other`.
 *
 * `strictlySequential` also orders group members by id so no two recipients
 * are ever eligible at once — required on AES/QES, where a TSP signature is
 * computed over a document snapshot and overlapping signers would invalidate
 * each other's /ByteRange.
 */
export const isRecipientBefore = (
  recipient: PositionedRecipient,
  other: PositionedRecipient,
  options: { strictlySequential?: boolean } = {},
): boolean => {
  const comparison = compareRecipientSigningPosition(recipient, other);

  if (comparison !== 0) {
    return comparison < 0;
  }

  if (!options.strictlySequential || !isSameSigningStep(recipient, other)) {
    return false;
  }

  return hasPersistedId(recipient) && hasPersistedId(other) && recipient.id < other.id;
};

/**
 * Whether an assistant sits in the last signing step (nobody after them to assist).
 */
export const isAssistantLastSigner = (recipients: RecipientWithSigningOrder[]) => {
  const nonCcRecipients = sortRecipientsBySigningPosition(recipients.filter((recipient) => !isCcRecipient(recipient)));

  const lastRecipient = nonCcRecipients[nonCcRecipients.length - 1];

  if (!lastRecipient) {
    return false;
  }

  return nonCcRecipients.some(
    (recipient) =>
      recipient.role === RecipientRole.ASSISTANT &&
      (recipient === lastRecipient || isSameSigningStep(recipient, lastRecipient)),
  );
};

export const sortRecipientsForSigningOrder = <T extends RecipientWithSigningOrder>(recipients: T[]): T[] => {
  return [...recipients].sort((r1, r2) => {
    const r1IsCcRecipient = isCcRecipient(r1);
    const r2IsCcRecipient = isCcRecipient(r2);

    // CC recipients always sort after non-CC recipients.
    if (r1IsCcRecipient !== r2IsCcRecipient) {
      return r1IsCcRecipient ? 1 : -1;
    }

    return compareRecipientSigningPosition(r1, r2);
  });
};

export const normalizeRecipientSigningOrders = <T extends RecipientWithSigningOrder>(
  recipients: T[],
  canUpdateRecipient: (recipient: T) => boolean = () => true,
): Array<T & { signingOrder?: number }> => {
  const nonCcRecipients = recipients.filter((recipient) => !isCcRecipient(recipient));
  const ccRecipients = recipients.filter((recipient) => isCcRecipient(recipient));

  const normalizedNonCcRecipients = nonCcRecipients.map((recipient, index) => ({
    ...recipient,
    signingOrder: canUpdateRecipient(recipient) ? index + 1 : (recipient.signingOrder ?? index + 1),
  }));

  const normalizedCcRecipients = ccRecipients.map((recipient) => ({
    ...recipient,
    signingOrder: undefined,
  }));

  return [...normalizedNonCcRecipients, ...normalizedCcRecipients];
};

/**
 * Returns recipients who are missing required fields for their role.
 *
 * Currently only SIGNERs are validated - they must have at least one signature field.
 */
export const getRecipientsWithMissingFields = <T extends Pick<TRecipientLite, 'id' | 'role'>>(
  recipients: T[],
  fields: Pick<Field, 'type' | 'recipientId'>[],
): T[] => {
  return recipients.filter((recipient) => {
    if (recipient.role === RecipientRole.SIGNER) {
      const hasSignatureField = fields.some(
        (field) => field.recipientId === recipient.id && isSignatureFieldType(field.type),
      );

      return !hasSignatureField;
    }

    return false;
  });
};

export const formatSigningLink = (token: string) => `${NEXT_PUBLIC_WEBAPP_URL()}/sign/${token}`;

/**
 * Whether a recipient can be modified by the document owner.
 */
export const canRecipientBeModified = (
  recipient: Pick<TRecipientLite, 'id' | 'role' | 'signingStatus'>,
  fields: Pick<Field, 'recipientId' | 'inserted'>[],
) => {
  if (!recipient) {
    return false;
  }

  // CCers can always be modified (unless document is completed).
  if (recipient.role === RecipientRole.CC) {
    return true;
  }

  // Deny if the recipient has already signed the document.
  if (recipient.signingStatus === SigningStatus.SIGNED) {
    return false;
  }

  // Deny if the recipient has inserted any fields.
  if (fields.some((field) => field.recipientId === recipient.id && field.inserted)) {
    return false;
  }

  return true;
};

/**
 * Editor-level wrapper around `canRecipientBeModified`.
 *
 * Template recipients and unsaved (id-less) recipients can always be modified.
 */
export const canEditorRecipientBeModified = (
  envelope: Pick<TEditorEnvelope, 'type' | 'recipients' | 'fields'>,
  recipientId?: number,
) => {
  if (envelope.type === EnvelopeType.TEMPLATE) {
    return true;
  }

  if (recipientId === undefined) {
    return true;
  }

  const recipient = envelope.recipients.find((r) => r.id === recipientId);

  // The envelope lags behind the form: a recipient the editor has just created
  // is not in it yet. Such a recipient cannot have acted on the document, so
  // treat an unknown id as modifiable — reporting it as locked would freeze
  // reordering for a document nobody has signed.
  if (!recipient) {
    return true;
  }

  return canRecipientBeModified(recipient, envelope.fields);
};

/**
 * Whether a recipient can have their fields modified by the document owner.
 *
 * A recipient can their fields modified if all the conditions are met:
 * - They are not a Viewer or CCer
 * - They can be modified (canRecipientBeModified)
 */
export const canRecipientFieldsBeModified = (
  recipient: Pick<TRecipientLite, 'id' | 'role' | 'signingStatus'>,
  fields: Pick<Field, 'recipientId' | 'inserted'>[],
) => {
  if (!canRecipientBeModified(recipient, fields)) {
    return false;
  }

  return recipient.role !== RecipientRole.VIEWER && recipient.role !== RecipientRole.CC;
};

export const mapRecipientToLegacyRecipient = (
  recipient: Recipient,
  envelope: Pick<Envelope, 'type' | 'secondaryId'>,
) => {
  const legacyId = extractLegacyIds(envelope);

  return {
    ...mapRecipientWithEmail(recipient),
    ...legacyId,
  };
};

/**
 * The recipient's email, or an empty string when they're identified by something else.
 */
export const extractRecipientEmail = (recipient: TRecipientIdentifier) =>
  recipient.identifierType === 'email' ? recipient.identifierValue : '';

/**
 * Adds the `email` that responses still return for integrations that predate the identifier fields.
 */
export const mapRecipientWithEmail = <T extends TRecipientIdentifier>(recipient: T) => ({
  ...recipient,
  email: extractRecipientEmail(recipient),
});

export const mapLegacyRecipientEmail = <T extends { email: string }>({ email, ...recipient }: T) => ({
  ...recipient,
  identifierType: 'email' as const,
  identifierValue: email,
});

export const findRecipientByEmail = <T extends TRecipientIdentifier>({
  recipients,
  userEmail,
  teamEmail,
}: {
  recipients: T[];
  userEmail: string;
  teamEmail?: string | null;
}) => recipients.find((r) => isRecipientEmailEqual(r, userEmail) || isRecipientEmailEqual(r, teamEmail));

/**
 * Exact match: callers lowercase both sides themselves when they need to. A blank email never
 * matches, so a blank email recipient isn't matched by a missing email.
 */
export const isRecipientEmailEqual = (recipient: TRecipientIdentifier, email: string | null | undefined) => {
  if (!email) {
    return false;
  }

  return recipient.identifierType === 'email' && recipient.identifierValue === email;
};

export const isRecipientEmailValidForSending = (recipient: TRecipientIdentifier) => {
  return recipient.identifierType === 'email' && zEmail().safeParse(recipient.identifierValue).success;
};

/**
 * Lowercases emails, and strips the spaces, dashes and brackets people type in phone numbers.
 */
export const normalizeRecipientIdentifier = ({
  identifierType,
  identifierValue,
}: TRecipientIdentifier): TRecipientIdentifier => {
  if (identifierType === 'phone') {
    return {
      identifierType: 'phone',
      identifierValue: identifierValue.replace(/[\s()-]/g, ''),
    };
  }

  return {
    identifierType: 'email',
    identifierValue: identifierValue.trim().toLowerCase(),
  };
};

/**
 * Blank and stand-in emails are replaced before anyone is identified by them, so they don't
 * count as using the email type until the document is sent.
 */
export const isRecipientIdentifierPlaceholder = ({ identifierType, identifierValue }: TRecipientIdentifier) =>
  identifierType === 'email' &&
  (identifierValue === '' ||
    identifierValue === DIRECT_TEMPLATE_RECIPIENT_EMAIL ||
    isTemplateRecipientEmailPlaceholder(identifierValue));

/**
 * Whether recipient auth applies anywhere on the document, globally or on any recipient.
 */
export const hasDocumentRecipientAuth = ({
  documentAuthOptions,
  recipients,
}: {
  documentAuthOptions: Envelope['authOptions'];
  recipients: Pick<Recipient, 'authOptions'>[];
}) => {
  const { documentAuthOption } = extractDocumentAuthMethods({
    documentAuth: documentAuthOptions,
  });

  return (
    documentAuthOption.globalAccessAuth.length > 0 ||
    documentAuthOption.globalActionAuth.length > 0 ||
    recipients.some((recipient) => {
      const { recipientAccessAuthRequired, recipientActionAuthRequired } = extractDocumentAuthMethods({
        documentAuth: documentAuthOptions,
        recipientAuth: recipient.authOptions,
      });

      return recipientAccessAuthRequired || recipientActionAuthRequired;
    })
  );
};

/**
 * Public API requests can still send the legacy `email` instead of the identifier fields.
 * When both are sent, the identifier fields win and `email` is ignored.
 * Returns the recipient with its identifier resolved and `email` removed.
 *
 * The identifier fields are validated here rather than in the request schemas, because a zod 3
 * refinement would stop those schemas from being extended.
 */
export const resolveRecipientIdentifier = <
  T extends { email?: string; identifierType?: string; identifierValue?: string },
>({
  email,
  identifierType,
  identifierValue,
  ...recipient
}: T) => {
  if (identifierType !== undefined || identifierValue !== undefined) {
    const result = ZRecipientIdentifierRequestSchema.safeParse({
      identifierType,
      identifierValue,
    });

    if (!result.success) {
      const [issue] = result.error.issues;

      throw new AppError(AppErrorCode.INVALID_BODY, {
        message: `${issue.path.join('.')}: ${issue.message}`,
      });
    }

    return { ...recipient, ...result.data };
  }

  if (email === undefined) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'A recipient identifier is required.',
    });
  }

  return mapLegacyRecipientEmail({ ...recipient, email });
};

type AssertRecipientIdentifiersAllowedOptions = {
  internalVersion: number;
  allowedIdentifierTypes: TRecipientIdentifierType[];
  documentAuthOptions: Envelope['authOptions'];
  recipients: Pick<Recipient, 'identifierType' | 'identifierValue' | 'role' | 'authOptions'>[];
};

/**
 * Validates the final recipients of a document. Phone recipients can't receive emails, so
 * anything that relies on one is rejected.
 */
export const assertRecipientIdentifiersAllowed = ({
  internalVersion,
  allowedIdentifierTypes,
  documentAuthOptions,
  recipients,
}: AssertRecipientIdentifiersAllowedOptions) => {
  // Sending rejects placeholders when the document doesn't allow email recipients.
  const disallowedRecipient = recipients.find(
    (recipient) =>
      !isRecipientIdentifierPlaceholder(recipient) && !allowedIdentifierTypes.includes(recipient.identifierType),
  );

  if (disallowedRecipient) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `Recipients identified by ${disallowedRecipient.identifierType} are not allowed on this document.`,
    });
  }

  const phoneRecipients = recipients.filter((recipient) => recipient.identifierType === 'phone');

  if (phoneRecipients.length === 0) {
    return;
  }

  if (internalVersion !== 2) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Phone recipients are only supported on V2 envelopes.',
    });
  }

  if (phoneRecipients.some((recipient) => isCcRecipient(recipient))) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Phone recipients can not be CC recipients, since CC recipients only receive emails.',
    });
  }

  if (hasDocumentRecipientAuth({ documentAuthOptions, recipients })) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Recipient authentication requires an email, so it can not be used on a document with phone recipients.',
    });
  }
};

/**
 * The legacy editor and signing flows only support email, so a V1 envelope only allows email,
 * whatever the team allows or the V1 envelope it's copied from was saved with.
 */
export const getAllowedRecipientIdentifiers = (
  internalVersion: number,
  allowedRecipientIdentifiers: TRecipientIdentifierType[],
): TRecipientIdentifierType[] => (internalVersion === 1 ? ['email'] : allowedRecipientIdentifiers);

/**
 * V1 envelopes are only ever written with email recipients, since the legacy editor and signing
 * flows can't handle anything else.
 */
export const assertV1EnvelopeRecipientsUseEmail = ({
  internalVersion,
  recipients,
}: {
  internalVersion: number;
  recipients: Pick<Recipient, 'identifierType'>[];
}) => {
  if (internalVersion === 1 && recipients.some((recipient) => recipient.identifierType !== 'email')) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'V1 envelopes only support email recipients.',
    });
  }
};

export const assertV1EnvelopeAllowsOnlyEmail = ({
  internalVersion,
  allowedRecipientIdentifiers,
}: {
  internalVersion: number;
  allowedRecipientIdentifiers: TRecipientIdentifierType[] | undefined;
}) => {
  if (
    internalVersion === 1 &&
    allowedRecipientIdentifiers !== undefined &&
    !isDeepEqual(allowedRecipientIdentifiers, ['email'])
  ) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'V1 envelopes only support email recipients.',
    });
  }
};

/**
 * Whether the recipient's signing window has expired.
 */
export const isRecipientExpired = (recipient: { expiresAt: Date | null }) => {
  return Boolean(recipient.expiresAt && new Date(recipient.expiresAt) <= new Date());
};

/**
 * Asserts that the recipient's signing window has not expired.
 *
 * Throws an AppError with RECIPIENT_EXPIRED if the expiration date has passed.
 */
export const assertRecipientNotExpired = (recipient: { expiresAt: Date | null }) => {
  if (isRecipientExpired(recipient)) {
    throw new AppError(AppErrorCode.RECIPIENT_EXPIRED, {
      message: 'Recipient signing window has expired',
    });
  }
};
