import { prisma } from '@documenso/prisma';

import { createEmbedSignatureKey } from './create-embed-signature-key';

export type GetEmbedSignatureOptions = {
  organisationId: string;
  identifierValue: string;
  clientUserId: string;
};

export const getEmbedSignature = async ({
  organisationId,
  identifierValue,
  clientUserId,
}: GetEmbedSignatureOptions) => {
  const key = createEmbedSignatureKey({ organisationId, identifierValue, clientUserId });

  const embedSignature = await prisma.embedSignature.findUnique({
    where: {
      key,
    },
    select: {
      signature: true,
    },
  });

  return embedSignature?.signature ?? null;
};
