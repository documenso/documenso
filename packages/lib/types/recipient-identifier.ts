import { z } from 'zod';

export const ZRecipientIdentifierTypeSchema = z.enum(['email', 'phone']);

export const ZRecipientIdentifierTypesSchema = ZRecipientIdentifierTypeSchema.array();

export type TRecipientIdentifierType = z.infer<typeof ZRecipientIdentifierTypeSchema>;

export type TRecipientIdentifier = {
  identifierType: TRecipientIdentifierType;
  identifierValue: string;
};
