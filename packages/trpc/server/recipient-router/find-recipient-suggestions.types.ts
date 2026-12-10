import { ZRecipientIdentifierTypeSchema } from '@documenso/lib/types/recipient-identifier';
import { RecipientSchema } from '@documenso/prisma/generated/zod/modelSchema/RecipientSchema';
import { z } from 'zod';

export const ZGetRecipientSuggestionsRequestSchema = z.object({
  query: z.string().default(''),
  identifierType: ZRecipientIdentifierTypeSchema.optional(),
});

export const ZGetRecipientSuggestionsResponseSchema = z.object({
  results: z.array(
    RecipientSchema.pick({
      identifierType: true,
      identifierValue: true,
    }).extend({
      name: z.string().nullable(),
    }),
  ),
});

export type TGetRecipientSuggestionsRequestSchema = z.infer<typeof ZGetRecipientSuggestionsRequestSchema>;

export type TGetRecipientSuggestionsResponseSchema = z.infer<typeof ZGetRecipientSuggestionsResponseSchema>;
