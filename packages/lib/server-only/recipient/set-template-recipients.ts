import {
  DIRECT_TEMPLATE_RECIPIENT_EMAIL,
  DIRECT_TEMPLATE_RECIPIENT_NAME,
} from '@documenso/lib/constants/direct-templates';
import { prisma } from '@documenso/prisma';
import type { Recipient } from '@prisma/client';
import { EnvelopeType, RecipientRole } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { type TRecipientActionAuthTypes, ZRecipientAuthOptionsSchema } from '../../types/document-auth';
import type { TRecipientIdentifier } from '../../types/recipient-identifier';
import { nanoid } from '../../universal/id';
import { createRecipientAuthOptions } from '../../utils/document-auth';
import { type EnvelopeIdOptions, mapSecondaryIdToTemplateId } from '../../utils/envelope';
import { assertRecipientIdsUnique } from '../../utils/fields';
import {
  assertRecipientIdentifiersAllowed,
  mapRecipientWithEmail,
  normalizeRecipientIdentifier,
} from '../../utils/recipients';
import { getEnvelopeWhereInput } from '../envelope/get-envelope-by-id';
import { lockEnvelope } from '../envelope/lock-envelope';
import { assertCompatibleRecipientGrouping } from '../signature-level/assert-compatible-recipient-grouping';
import { assertCompatibleRecipientRole } from '../signature-level/assert-compatible-recipient-role';
import { resolveReplacedRecipientSigningOrders } from './assign-omitted-recipient-signing-orders';

export type SetTemplateRecipientsOptions = {
  userId: number;
  teamId: number;
  id: EnvelopeIdOptions;
  recipients: RecipientData[];
};

export const setTemplateRecipients = async ({ userId, teamId, id, recipients }: SetTemplateRecipientsOptions) => {
  assertRecipientIdsUnique(recipients);

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id,
    type: EnvelopeType.TEMPLATE,
    userId,
    teamId,
  });

  const envelope = await prisma.envelope.findFirst({
    where: envelopeWhereInput,
    include: {
      documentMeta: {
        select: {
          allowedRecipientIdentifiers: true,
        },
      },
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

  if (!envelope) {
    throw new Error('Template not found');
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

  const { existingRecipients, persistedRecipients, removedRecipients } = await prisma.$transaction(async (tx) => {
    await lockEnvelope(tx, envelope.id);

    const lockedEnvelope = await tx.envelope.findFirstOrThrow({
      where: {
        id: envelope.id,
      },
      include: {
        directLink: true,
        recipients: true,
      },
    });

    const existingRecipients = lockedEnvelope.recipients;

    const { recipients: normalizedRecipients, requestedOrderRecipients } = resolveReplacedRecipientSigningOrders({
      recipients: recipients.map((recipient) => {
        // Force replace any changes to the name or identifier of the direct recipient.
        if (lockedEnvelope.directLink && recipient.id === lockedEnvelope.directLink.directTemplateRecipientId) {
          return {
            ...recipient,
            identifierType: 'email' as const,
            identifierValue: DIRECT_TEMPLATE_RECIPIENT_EMAIL,
            name: DIRECT_TEMPLATE_RECIPIENT_NAME,
          };
        }

        return {
          ...recipient,
          ...normalizeRecipientIdentifier(recipient),
        };
      }),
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

    if (lockedEnvelope.directLink !== null) {
      const updatedDirectRecipient = recipients.find(
        (recipient) => recipient.id === lockedEnvelope.directLink?.directTemplateRecipientId,
      );

      const deletedDirectRecipient = removedRecipients.find(
        (recipient) => recipient.id === lockedEnvelope.directLink?.directTemplateRecipientId,
      );

      if (updatedDirectRecipient?.role === RecipientRole.CC) {
        throw new AppError(AppErrorCode.INVALID_BODY, {
          message: 'Cannot set direct recipient as CC',
        });
      }

      if (deletedDirectRecipient) {
        throw new AppError(AppErrorCode.INVALID_BODY, {
          message: 'Cannot delete direct recipient while direct template exists',
        });
      }
    }

    const linkedRecipients = normalizedRecipients.map((recipient) => {
      const existing = existingRecipients.find((existingRecipient) => existingRecipient.id === recipient.id);

      let authOptions = ZRecipientAuthOptionsSchema.parse(existing?.authOptions);

      if (recipient.actionAuth !== undefined) {
        authOptions = createRecipientAuthOptions({
          accessAuth: authOptions.accessAuth,
          actionAuth: recipient.actionAuth,
        });
      }

      return {
        ...recipient,
        authOptions,
        _persisted: existing,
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
    }

    return {
      existingRecipients,
      persistedRecipients,
      removedRecipients,
    };
  });

  // Filter out recipients that have been removed or have been updated.
  const filteredRecipients: RecipientDataWithClientId[] = existingRecipients.filter((recipient) => {
    const isRemoved = removedRecipients.find((removedRecipient) => removedRecipient.id === recipient.id);
    const isUpdated = persistedRecipients.find((persistedRecipient) => persistedRecipient.id === recipient.id);

    return !isRemoved && !isUpdated;
  });

  return {
    recipients: [...filteredRecipients, ...persistedRecipients].map((recipient) => ({
      ...mapRecipientWithEmail(recipient),
      documentId: null,
      templateId: mapSecondaryIdToTemplateId(envelope.secondaryId),
    })),
  };
};

type RecipientData = TRecipientIdentifier & {
  id?: number;
  clientId?: string | null;
  name: string;
  role: RecipientRole;
  signingOrder?: number | null;
  actionAuth?: TRecipientActionAuthTypes[];
};

type RecipientDataWithClientId = Recipient & {
  clientId?: string | null;
};
