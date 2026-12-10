import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import type { TRecipientAccessAuthTypes } from '@documenso/lib/types/document-auth';
import { type TRecipientActionAuthTypes, ZRecipientAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import type { ApiRequestMetadata } from '@documenso/lib/universal/extract-request-metadata';
import {
  createDocumentAuditLogData,
  diffRecipientChanges,
  extractRecipientAuditLogIdentifier,
} from '@documenso/lib/utils/document-audit-logs';
import { createRecipientAuthOptions } from '@documenso/lib/utils/document-auth';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, RecipientRole, SendStatus, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import type { TRecipientIdentifier } from '../../types/recipient-identifier';
import { extractLegacyIds } from '../../universal/id';
import type { EnvelopeIdOptions } from '../../utils/envelope';
import { assertRecipientIdsUnique, mapFieldToLegacyField } from '../../utils/fields';
import {
  assertRecipientIdentifiersAllowed,
  canRecipientBeModified,
  mapRecipientWithEmail,
  normalizeRecipientIdentifier,
} from '../../utils/recipients';
import { assertEnvelopeMutable } from '../envelope/assert-envelope-mutable';
import { getEnvelopeWhereInput } from '../envelope/get-envelope-by-id';
import { lockEnvelope } from '../envelope/lock-envelope';
import { assertCompatibleRecipientGrouping } from '../signature-level/assert-compatible-recipient-grouping';
import { assertCompatibleRecipientRole } from '../signature-level/assert-compatible-recipient-role';

export interface UpdateEnvelopeRecipientsOptions {
  userId: number;
  teamId: number;
  id: EnvelopeIdOptions;
  recipients: ({
    id: number;
    /**
     * For email-only callers (API V1, deprecated API V2 routes). Unlike the identifier fields, it
     * can't change the type of a recipient that isn't identified by an email.
     */
    email?: string;
    name?: string;
    role?: RecipientRole;
    signingOrder?: number | null;
    accessAuth?: TRecipientAccessAuthTypes[];
    actionAuth?: TRecipientActionAuthTypes[];
  } & (TRecipientIdentifier | { identifierType?: undefined; identifierValue?: undefined }))[];
  requestMetadata: ApiRequestMetadata;
}

export const updateEnvelopeRecipients = async ({
  userId,
  teamId,
  id,
  recipients,
  requestMetadata,
}: UpdateEnvelopeRecipientsOptions) => {
  assertRecipientIdsUnique(recipients);

  const { envelopeWhereInput } = await getEnvelopeWhereInput({
    id,
    type: null,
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
    throw new AppError(AppErrorCode.NOT_FOUND, {
      message: 'Envelope not found',
    });
  }

  assertEnvelopeMutable(envelope);

  if (envelope.completedAt) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: 'Envelope already complete',
    });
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
    if (recipient.role === undefined) {
      continue;
    }

    assertCompatibleRecipientRole({
      signatureLevel: envelope.signatureLevel,
      role: recipient.role,
    });
  }

  const updatedRecipients = await prisma.$transaction(async (tx) => {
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
        message: 'Envelope already complete',
      });
    }

    const orderUpdates = recipients.flatMap((update) => {
      const existingRecipient = lockedEnvelope.recipients.find((recipient) => recipient.id === update.id);

      if (!existingRecipient || update.signingOrder === undefined) {
        return [];
      }

      return [{ ...existingRecipient, ...update }];
    });

    const orderUpdateIds = new Set(orderUpdates.map((recipient) => recipient.id));

    assertCompatibleRecipientGrouping({
      signatureLevel: lockedEnvelope.signatureLevel,
      recipients: orderUpdates,
      existingRecipients: lockedEnvelope.recipients.filter((recipient) => !orderUpdateIds.has(recipient.id)),
    });

    const recipientsToUpdate = recipients.map((recipient) => {
      const originalRecipient = lockedEnvelope.recipients.find(
        (existingRecipient) => existingRecipient.id === recipient.id,
      );

      if (!originalRecipient) {
        throw new AppError(AppErrorCode.NOT_FOUND, {
          message: `Recipient with id ${recipient.id} not found`,
        });
      }

      if (!canRecipientBeModified(originalRecipient, lockedEnvelope.fields)) {
        throw new AppError(AppErrorCode.INVALID_REQUEST, {
          message: 'Cannot modify a recipient who has already interacted with the document',
        });
      }

      const { email, identifierType, identifierValue, ...updateData } = recipient;

      if (email !== undefined && originalRecipient.identifierType !== 'email') {
        throw new AppError(AppErrorCode.INVALID_BODY, {
          message: `Recipient with id ${recipient.id} is not identified by an email, use the envelope API to update it`,
        });
      }

      const updatedIdentifier = normalizeRecipientIdentifier(
        identifierType !== undefined
          ? { identifierType, identifierValue }
          : {
              identifierType: originalRecipient.identifierType,
              identifierValue: email ?? originalRecipient.identifierValue,
            },
      );

      let authOptions = ZRecipientAuthOptionsSchema.parse(originalRecipient.authOptions);

      if (updateData.actionAuth !== undefined || updateData.accessAuth !== undefined) {
        authOptions = createRecipientAuthOptions({
          accessAuth: updateData.accessAuth || authOptions.accessAuth,
          actionAuth: updateData.actionAuth || authOptions.actionAuth,
        });
      }

      return {
        originalRecipient,
        mergedRecipient: {
          ...originalRecipient,
          ...updateData,
          ...updatedIdentifier,
          authOptions,
        },
      };
    });

    const updatedRecipientIds = new Set(recipientsToUpdate.map(({ originalRecipient }) => originalRecipient.id));

    assertRecipientIdentifiersAllowed({
      internalVersion: envelope.internalVersion,
      allowedIdentifierTypes: envelope.documentMeta.allowedRecipientIdentifiers,
      documentAuthOptions: envelope.authOptions,
      recipients: [
        ...lockedEnvelope.recipients.filter((recipient) => !updatedRecipientIds.has(recipient.id)),
        ...recipientsToUpdate.map(({ mergedRecipient }) => mergedRecipient),
      ],
    });

    return await Promise.all(
      recipientsToUpdate.map(async ({ originalRecipient, mergedRecipient }) => {
        const updatedRecipient = await tx.recipient.update({
          where: {
            id: originalRecipient.id,
            envelopeId: envelope.id,
          },
          data: {
            name: mergedRecipient.name,
            identifierType: mergedRecipient.identifierType,
            identifierValue: mergedRecipient.identifierValue,
            role: mergedRecipient.role,
            signingOrder: mergedRecipient.signingOrder,
            envelopeId: envelope.id,
            sendStatus: mergedRecipient.role === RecipientRole.CC ? SendStatus.SENT : SendStatus.NOT_SENT,
            signingStatus: mergedRecipient.role === RecipientRole.CC ? SigningStatus.SIGNED : SigningStatus.NOT_SIGNED,
            authOptions: mergedRecipient.authOptions,
          },
          include: {
            fields: true,
          },
        });

        // Clear all fields if the recipient role is changed to a type that cannot have fields.
        if (
          originalRecipient.role !== updatedRecipient.role &&
          (updatedRecipient.role === RecipientRole.CC || updatedRecipient.role === RecipientRole.VIEWER)
        ) {
          await tx.field.deleteMany({
            where: {
              recipientId: updatedRecipient.id,
            },
          });
        }

        // Handle recipient updated audit log.
        if (envelope.type === EnvelopeType.DOCUMENT) {
          const changes = diffRecipientChanges(originalRecipient, updatedRecipient);

          if (changes.length > 0) {
            await tx.documentAuditLog.create({
              data: createDocumentAuditLogData({
                type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
                envelopeId: envelope.id,
                metadata: requestMetadata,
                data: {
                  ...extractRecipientAuditLogIdentifier(updatedRecipient),
                  recipientName: updatedRecipient.name,
                  recipientId: updatedRecipient.id,
                  recipientRole: updatedRecipient.role,
                  changes,
                },
              }),
            });
          }
        }

        return updatedRecipient;
      }),
    );
  });

  return {
    recipients: updatedRecipients.map((recipient) => ({
      ...mapRecipientWithEmail(recipient),
      ...extractLegacyIds(envelope),
      fields: recipient.fields.map((field) => mapFieldToLegacyField(field, envelope)),
    })),
  };
};
