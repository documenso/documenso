import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import type { TRecipientAccessAuthTypes } from '@documenso/lib/types/document-auth';
import { type TRecipientActionAuthTypes, ZRecipientAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import type { ApiRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import { nanoid } from '@documenso/lib/universal/id';
import {
  createDocumentAuditLogData,
  diffRecipientChanges,
  extractRecipientAuditLogIdentifier,
} from '@documenso/lib/utils/document-audit-logs';
import { createRecipientAuthOptions } from '@documenso/lib/utils/document-auth';
import { prisma } from '@documenso/prisma';
import type { Recipient } from '@prisma/client';
import { EnvelopeType, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';
import { isDeepEqual } from 'remeda';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { jobs } from '../../jobs/client';
import { extractDerivedDocumentEmailSettings } from '../../types/document-email';
import type { TRecipientIdentifier } from '../../types/recipient-identifier';
import { type EnvelopeIdOptions, mapSecondaryIdToDocumentId } from '../../utils/envelope';
import { assertRecipientIdsUnique } from '../../utils/fields';
import {
  assertRecipientIdentifiersAllowed,
  canRecipientBeModified,
  extractRecipientEmail,
  isRecipientEmailValidForSending,
  mapRecipientWithEmail,
  normalizeRecipientIdentifier,
} from '../../utils/recipients';
import { assertEnvelopeMutable } from '../envelope/assert-envelope-mutable';
import { getEnvelopeWhereInput } from '../envelope/get-envelope-by-id';
import { lockEnvelope } from '../envelope/lock-envelope';
import { assertCompatibleRecipientGrouping } from '../signature-level/assert-compatible-recipient-grouping';
import { assertCompatibleRecipientRole } from '../signature-level/assert-compatible-recipient-role';
import { resolveReplacedRecipientSigningOrders } from './assign-omitted-recipient-signing-orders';

export interface SetDocumentRecipientsOptions {
  userId: number;
  teamId: number;
  id: EnvelopeIdOptions;
  recipients: RecipientData[];
  requestMetadata: ApiRequestMetadata;
}

export const setDocumentRecipients = async ({
  userId,
  teamId,
  id,
  recipients,
  requestMetadata,
}: SetDocumentRecipientsOptions) => {
  assertRecipientIdsUnique(recipients);

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id,
    type: EnvelopeType.DOCUMENT,
    userId,
    teamId,
  });

  const envelope = await prisma.envelope.findFirst({
    where: envelopeWhereInput,
    include: {
      documentMeta: true,
      team: {
        select: {
          organisation: {
            select: {
              organisationClaim: true,
            },
          },
        },
      },
    },
  });

  const user = await prisma.user.findFirstOrThrow({
    where: {
      id: userId,
    },
    select: {
      id: true,
      name: true,
      email: true,
    },
  });

  if (!envelope) {
    throw new Error('Document not found');
  }

  assertEnvelopeMutable(envelope);

  if (envelope.completedAt) {
    throw new Error('Document already complete');
  }

  const recipientsHaveActionAuth = recipients.some(
    (recipient) => recipient.actionAuth && recipient.actionAuth.length > 0,
  );

  // Check if user has permission to set the global action auth.
  if (recipientsHaveActionAuth && !envelope.team.organisation.organisationClaim.flags.cfr21) {
    throw new AppError(AppErrorCode.UNAUTHORIZED, {
      message: 'You do not have permission to set the action auth',
    });
  }

  for (const recipient of recipients) {
    assertCompatibleRecipientRole({
      signatureLevel: envelope.signatureLevel,
      role: recipient.role,
    });
  }

  const { existingRecipients, removedRecipients, persistedRecipients } = await prisma.$transaction(async (tx) => {
    await lockEnvelope(tx, envelope.id);

    const lockedEnvelope = await tx.envelope.findFirstOrThrow({
      where: {
        id: envelope.id,
      },
      include: {
        recipients: true,
        fields: true,
      },
    });

    await assertEnvelopeMutable(lockedEnvelope);

    if (lockedEnvelope.completedAt) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'Document already complete',
      });
    }

    const existingRecipients = lockedEnvelope.recipients;

    const { recipients: normalizedRecipients, requestedOrderRecipients } = resolveReplacedRecipientSigningOrders({
      recipients: recipients.map((recipient) => ({
        ...recipient,
        ...normalizeRecipientIdentifier(recipient),
      })),
      existingRecipients,
    });

    assertCompatibleRecipientGrouping({
      signatureLevel: envelope.signatureLevel,
      recipients: requestedOrderRecipients,
      existingRecipients: normalizedRecipients.filter((recipient) => !requestedOrderRecipients.includes(recipient)),
    });

    const removedRecipients = existingRecipients.filter(
      (existingRecipient) => !normalizedRecipients.find((recipient) => recipient.id === existingRecipient.id),
    );

    for (const removedRecipient of removedRecipients) {
      if (!canRecipientBeModified(removedRecipient, lockedEnvelope.fields)) {
        throw new AppError(AppErrorCode.INVALID_REQUEST, {
          message: 'Recipient has already interacted with the document.',
        });
      }
    }

    const linkedRecipients = normalizedRecipients.map((recipient) => {
      const existing = existingRecipients.find((existingRecipient) => existingRecipient.id === recipient.id);

      const canPersistedRecipientBeModified = existing && canRecipientBeModified(existing, lockedEnvelope.fields);

      if (
        existing &&
        hasRecipientBeenChanged(existing, recipient) &&
        !canRecipientBeModified(existing, lockedEnvelope.fields)
      ) {
        throw new AppError(AppErrorCode.INVALID_REQUEST, {
          message: 'Cannot modify a recipient who has already interacted with the document',
        });
      }

      let authOptions = ZRecipientAuthOptionsSchema.parse(existing?.authOptions);

      if (recipient.actionAuth !== undefined || recipient.accessAuth !== undefined) {
        authOptions = createRecipientAuthOptions({
          accessAuth: recipient.accessAuth || authOptions.accessAuth,
          actionAuth: recipient.actionAuth || authOptions.actionAuth,
        });
      }

      return {
        ...recipient,
        authOptions,
        _persisted: existing,
        canPersistedRecipientBeModified,
      };
    });

    assertRecipientIdentifiersAllowed({
      internalVersion: envelope.internalVersion,
      allowedIdentifierTypes: envelope.documentMeta.allowedRecipientIdentifiers,
      documentAuthOptions: envelope.authOptions,
      recipients: linkedRecipients,
    });

    const persistedRecipients = await Promise.all(
      linkedRecipients.map(async (recipient) => {
        if (recipient._persisted && !recipient.canPersistedRecipientBeModified) {
          return {
            ...recipient._persisted,
            clientId: recipient.clientId,
          };
        }

        const upsertedRecipient = await tx.recipient.upsert({
          where: {
            id: recipient._persisted?.id ?? -1,
            envelopeId: envelope.id,
          },
          update: {
            name: recipient.name,
            identifierType: recipient.identifierType,
            identifierValue: recipient.identifierValue,
            role: recipient.role,
            signingOrder: recipient.signingOrder,
            envelopeId: envelope.id,
            sendStatus: recipient.role === RecipientRole.CC ? SendStatus.SENT : SendStatus.NOT_SENT,
            signingStatus: recipient.role === RecipientRole.CC ? SigningStatus.SIGNED : SigningStatus.NOT_SIGNED,
            authOptions: recipient.authOptions,
          },
          create: {
            name: recipient.name,
            identifierType: recipient.identifierType,
            identifierValue: recipient.identifierValue,
            role: recipient.role,
            signingOrder: recipient.signingOrder,
            token: nanoid(),
            envelopeId: envelope.id,
            sendStatus: recipient.role === RecipientRole.CC ? SendStatus.SENT : SendStatus.NOT_SENT,
            signingStatus: recipient.role === RecipientRole.CC ? SigningStatus.SIGNED : SigningStatus.NOT_SIGNED,
            authOptions: recipient.authOptions,
          },
        });

        const recipientId = upsertedRecipient.id;

        // Clear all fields if the recipient role is changed to a type that cannot have fields.
        if (
          recipient._persisted &&
          recipient._persisted.role !== recipient.role &&
          (recipient.role === RecipientRole.CC || recipient.role === RecipientRole.VIEWER)
        ) {
          await tx.field.deleteMany({
            where: {
              recipientId,
            },
          });
        }

        const baseAuditLog = {
          ...extractRecipientAuditLogIdentifier(upsertedRecipient),
          recipientName: upsertedRecipient.name,
          recipientId,
          recipientRole: upsertedRecipient.role,
        };

        const changes = recipient._persisted ? diffRecipientChanges(recipient._persisted, upsertedRecipient) : [];

        // Handle recipient updated audit log.
        if (recipient._persisted && changes.length > 0) {
          await tx.documentAuditLog.create({
            data: createDocumentAuditLogData({
              type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
              envelopeId: envelope.id,
              metadata: requestMetadata,
              data: {
                changes,
                ...baseAuditLog,
              },
            }),
          });
        }

        // Handle recipient created audit log.
        if (!recipient._persisted) {
          await tx.documentAuditLog.create({
            data: createDocumentAuditLogData({
              type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_CREATED,
              envelopeId: envelope.id,
              metadata: requestMetadata,
              data: {
                ...baseAuditLog,
                accessAuth: recipient.accessAuth || [],
                actionAuth: recipient.actionAuth || [],
              },
            }),
          });
        }

        return {
          ...upsertedRecipient,
          clientId: recipient.clientId,
        };
      }),
    );

    if (removedRecipients.length > 0) {
      await tx.recipient.deleteMany({
        where: {
          id: {
            in: removedRecipients.map((recipient) => recipient.id),
          },
        },
      });

      await tx.documentAuditLog.createMany({
        data: removedRecipients.map((recipient) =>
          createDocumentAuditLogData({
            type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_DELETED,
            envelopeId: envelope.id,
            metadata: requestMetadata,
            data: {
              ...extractRecipientAuditLogIdentifier(recipient),
              recipientName: recipient.name,
              recipientId: recipient.id,
              recipientRole: recipient.role,
            },
          }),
        ),
      });
    }

    return {
      existingRecipients,
      removedRecipients,
      persistedRecipients,
    };
  });

  if (removedRecipients.length > 0) {
    const isRecipientRemovedEmailEnabled = extractDerivedDocumentEmailSettings(envelope.documentMeta).recipientRemoved;

    if (isRecipientRemovedEmailEnabled) {
      await Promise.all(
        removedRecipients.map(async (recipient) => {
          if (
            recipient.sendStatus !== SendStatus.SENT ||
            recipient.role === RecipientRole.CC ||
            !isRecipientEmailValidForSending(recipient)
          ) {
            return;
          }

          await jobs.triggerJob({
            name: 'send.recipient.removed.email',
            payload: {
              envelopeId: envelope.id,
              recipientEmail: extractRecipientEmail(recipient),
              recipientName: recipient.name,
              inviterName: user.name || undefined,
            },
          });
        }),
      );
    }
  }

  // Filter out recipients that have been removed or have been updated.
  const filteredRecipients: RecipientDataWithClientId[] = existingRecipients.filter((recipient) => {
    const isRemoved = removedRecipients.find((removedRecipient) => removedRecipient.id === recipient.id);
    const isUpdated = persistedRecipients.find((persistedRecipient) => persistedRecipient.id === recipient.id);

    return !isRemoved && !isUpdated;
  });

  return {
    recipients: [...filteredRecipients, ...persistedRecipients].map((recipient) => ({
      ...mapRecipientWithEmail(recipient),
      documentId: mapSecondaryIdToDocumentId(envelope.secondaryId),
      templateId: null,
    })),
  };
};

/**
 * If you change this you MUST update the `hasRecipientBeenChanged` function.
 */
type RecipientData = TRecipientIdentifier & {
  id?: number | null;
  clientId?: string | null;
  name: string;
  role: RecipientRole;
  signingOrder?: number | null;
  accessAuth?: TRecipientAccessAuthTypes[];
  actionAuth?: TRecipientActionAuthTypes[];
};

type RecipientDataWithClientId = Recipient & {
  clientId?: string | null;
};

const hasRecipientBeenChanged = (recipient: Recipient, newRecipientData: RecipientData) => {
  const authOptions = ZRecipientAuthOptionsSchema.parse(recipient.authOptions);

  // Omitted auth keeps the stored value when written, so it is not a change. The editors never
  // send `accessAuth`, which would otherwise lock every save once a recipient with it has signed.
  const hasAccessAuthChanged =
    newRecipientData.accessAuth !== undefined && !isDeepEqual(authOptions.accessAuth, newRecipientData.accessAuth);
  const hasActionAuthChanged =
    newRecipientData.actionAuth !== undefined && !isDeepEqual(authOptions.actionAuth, newRecipientData.actionAuth);

  return (
    recipient.identifierType !== newRecipientData.identifierType ||
    recipient.identifierValue !== newRecipientData.identifierValue ||
    recipient.name !== newRecipientData.name ||
    recipient.role !== newRecipientData.role ||
    // Null and undefined both mean "no order": the request schema cannot
    // carry null, so a persisted null arrives as undefined
    (recipient.signingOrder ?? null) !== (newRecipientData.signingOrder ?? null) ||
    hasAccessAuthChanged ||
    hasActionAuthChanged
  );
};
