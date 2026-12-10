import { z } from 'zod';

import { zEmail } from '../utils/zod';
import { transformEmbedRecipientIdentifier, ZBaseEmbedDataSchema } from './embed-base-schemas';
import { ZRecipientIdentifierTypeSchema } from './recipient-identifier';

export const ZSignDocumentEmbedDataSchema = ZBaseEmbedDataSchema.extend({
  email: z
    .union([z.literal(''), zEmail()])
    .optional()
    .transform((value) => value || undefined),
  lockEmail: z.boolean().optional().default(false),
  identifierType: ZRecipientIdentifierTypeSchema.optional(),
  identifierValue: z.string().optional(),
  lockIdentifier: z.boolean().optional(),
  name: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  lockName: z.boolean().optional().default(false),
  allowDocumentRejection: z.boolean().optional(),
  allowDownloadPDF: z.boolean().optional().default(true),
  showOtherRecipientsCompletedFields: z.boolean().optional(),
}).transform(transformEmbedRecipientIdentifier);
