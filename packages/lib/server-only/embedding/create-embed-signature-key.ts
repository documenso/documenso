import { createHash } from 'node:crypto';

export type CreateEmbedSignatureKeyOptions = {
  organisationId: string;
  identifierValue: string;
  clientUserId: string;
};

// Hashed so the stored row contains neither the recipient's email or phone number nor the
// embedder's identifier. The identifier type isn't part of the key, so email recipients keep the
// keys their signatures were saved under before phone recipients existed.
export const createEmbedSignatureKey = ({
  organisationId,
  identifierValue,
  clientUserId,
}: CreateEmbedSignatureKeyOptions) => {
  const normalisedIdentifierValue = identifierValue.trim().toLowerCase();

  return createHash('sha256').update(`${organisationId}:${normalisedIdentifierValue}:${clientUserId}`).digest('hex');
};
