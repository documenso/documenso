import { ZRecipientIdentifierResponseFields } from '@documenso/lib/types/recipient';
import RecipientSchema from '@documenso/prisma/generated/zod/modelSchema/RecipientSchema';
import { z } from 'zod';

// Common schemas between envelope routes.

export const ZRecipientWithSigningUrlSchema = RecipientSchema.pick({
  id: true,
  name: true,
  token: true,
  role: true,
  signingOrder: true,
}).extend({
  ...ZRecipientIdentifierResponseFields,
  signingUrl: z.string().describe('The URL which the recipient uses to sign the document.'),
});
