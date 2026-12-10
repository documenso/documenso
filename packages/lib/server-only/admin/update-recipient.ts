import { prisma } from '@documenso/prisma';
import { type RecipientRole, SigningStatus } from '@prisma/client';

import type { TRecipientIdentifier } from '../../types/recipient-identifier';
import { assertRecipientIdentifiersAllowed, normalizeRecipientIdentifier } from '../../utils/recipients';

export type UpdateRecipientOptions = {
  id: number;
  name: string | undefined;
  role: RecipientRole | undefined;
} & (TRecipientIdentifier | { identifierType?: undefined; identifierValue?: undefined });

export const updateRecipient = async ({ id, name, identifierType, identifierValue, role }: UpdateRecipientOptions) => {
  const recipient = await prisma.recipient.findFirstOrThrow({
    where: {
      id,
    },
    include: {
      envelope: {
        select: {
          internalVersion: true,
          authOptions: true,
          documentMeta: {
            select: {
              allowedRecipientIdentifiers: true,
            },
          },
          recipients: {
            select: {
              id: true,
              identifierType: true,
              identifierValue: true,
              role: true,
              authOptions: true,
            },
          },
        },
      },
    },
  });

  if (recipient.signingStatus === SigningStatus.SIGNED) {
    throw new Error('Cannot update a recipient that has already signed.');
  }

  const updatedIdentifier =
    identifierType !== undefined ? normalizeRecipientIdentifier({ identifierType, identifierValue }) : undefined;

  const { envelope } = recipient;

  assertRecipientIdentifiersAllowed({
    internalVersion: envelope.internalVersion,
    allowedIdentifierTypes: envelope.documentMeta.allowedRecipientIdentifiers,
    documentAuthOptions: envelope.authOptions,
    recipients: envelope.recipients.map((envelopeRecipient) =>
      envelopeRecipient.id === id
        ? {
            ...envelopeRecipient,
            ...updatedIdentifier,
            role: role ?? envelopeRecipient.role,
          }
        : envelopeRecipient,
    ),
  });

  return await prisma.recipient.update({
    where: {
      id,
    },
    data: {
      name,
      ...updatedIdentifier,
      role,
    },
  });
};
