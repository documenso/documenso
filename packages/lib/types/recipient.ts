import { RecipientSchema } from '@documenso/prisma/generated/zod/modelSchema/RecipientSchema';
import { TeamSchema } from '@documenso/prisma/generated/zod/modelSchema/TeamSchema';
import { UserSchema } from '@documenso/prisma/generated/zod/modelSchema/UserSchema';
import { z } from 'zod';

import { zEmail, zPhone } from '../utils/zod';
import { ZFieldSchema } from './field';
import { ZRecipientIdentifierTypeSchema, ZRecipientIdentifierTypesSchema } from './recipient-identifier';

export const ZRecipientIdentifierResponseFields = {
  identifierType: ZRecipientIdentifierTypeSchema.describe('How the recipient is identified.'),
  identifierValue: z
    .string()
    .describe('The email address, or the phone number in E.164 format. Empty until the recipient provides it.'),
  email: z
    .string()
    .describe(
      'Deprecated, use `identifierType` and `identifierValue` instead. Empty when the recipient is not identified by an email.',
    ),
};

/**
 * The full recipient response schema.
 *
 * Mainly used for returning a single recipient from the API.
 */
export const ZRecipientSchema = RecipientSchema.pick({
  envelopeId: true,
  role: true,
  readStatus: true,
  signingStatus: true,
  sendStatus: true,
  id: true,
  name: true,
  token: true,
  documentDeletedAt: true,
  expired: true, // deprecated Not in use. To be removed in a future migration.
  expiresAt: true,
  expirationNotifiedAt: true,
  signedAt: true,
  authOptions: true,
  signingOrder: true,
  rejectionReason: true,
}).extend({
  ...ZRecipientIdentifierResponseFields,
  fields: ZFieldSchema.array(),

  // Backwards compatibility.
  documentId: z.number().nullish(),
  templateId: z.number().nullish(),
});

/**
 * A lite version of the recipient response schema without relations.
 */
export const ZRecipientLiteSchema = RecipientSchema.pick({
  envelopeId: true,
  role: true,
  readStatus: true,
  signingStatus: true,
  sendStatus: true,
  id: true,
  name: true,
  token: true,
  documentDeletedAt: true,
  expired: true, // !: deprecated Not in use. To be removed in a future migration.
  expiresAt: true,
  expirationNotifiedAt: true,
  signedAt: true,
  authOptions: true,
  signingOrder: true,
  rejectionReason: true,
}).extend({
  ...ZRecipientIdentifierResponseFields,

  // Backwards compatibility.
  documentId: z.number().nullish(),
  templateId: z.number().nullish(),
});

/**
 * A version of the recipient response schema when returning multiple recipients at once from a single API endpoint.
 */
export const ZRecipientManySchema = RecipientSchema.pick({
  envelopeId: true,
  role: true,
  readStatus: true,
  signingStatus: true,
  sendStatus: true,
  id: true,
  name: true,
  token: true,
  documentDeletedAt: true,
  expired: true, // !: deprecated Not in use. To be removed in a future migration.
  expiresAt: true,
  expirationNotifiedAt: true,
  signedAt: true,
  authOptions: true,
  signingOrder: true,
  rejectionReason: true,
}).extend({
  ...ZRecipientIdentifierResponseFields,
  user: UserSchema.pick({
    id: true,
    name: true,
    email: true,
  }),
  recipients: RecipientSchema.array(),
  team: TeamSchema.pick({
    id: true,
    url: true,
  }).nullable(),

  // Backwards compatibility.
  documentId: z.number().nullish(),
  templateId: z.number().nullish(),
});

export const ZEnvelopeRecipientSchema = ZRecipientSchema.omit({
  documentId: true,
  templateId: true,
});

export const ZEnvelopeRecipientLiteSchema = ZRecipientLiteSchema.omit({
  documentId: true,
  templateId: true,
});

export const ZEnvelopeRecipientManySchema = ZRecipientManySchema.omit({
  documentId: true,
  templateId: true,
});

export type TRecipientSchema = z.infer<typeof ZRecipientSchema>;
export type TRecipientLite = z.infer<typeof ZRecipientLiteSchema>;
export type TRecipientMany = z.infer<typeof ZRecipientManySchema>;
export type TEnvelopeRecipientSchema = z.infer<typeof ZEnvelopeRecipientSchema>;
export type TEnvelopeRecipientLite = z.infer<typeof ZEnvelopeRecipientLiteSchema>;
export type TEnvelopeRecipientMany = z.infer<typeof ZEnvelopeRecipientManySchema>;

export const ZRecipientEmailSchema = z.union([z.literal(''), zEmail('Invalid email').trim().toLowerCase().max(254)]);

/**
 * An empty value is allowed for either type, the recipient provides it when signing.
 */
export const ZRecipientIdentifierRequestSchema = z.discriminatedUnion('identifierType', [
  z.object({
    identifierType: z.literal('email'),
    identifierValue: ZRecipientEmailSchema,
  }),
  z.object({
    identifierType: z.literal('phone'),
    identifierValue: z.union([z.literal(''), zPhone()]),
  }),
]);

/**
 * For recipients entered while signing (direct template recipients, dictated next signers), who
 * have no later point to provide an email or phone number.
 */
export const ZNonEmptyRecipientIdentifierRequestSchema = ZRecipientIdentifierRequestSchema.refine(
  (identifier) => identifier.identifierValue !== '',
  {
    message: 'An email or phone number is required',
    path: ['identifierValue'],
  },
);

export const ZRecipientIdentifierTypesRequestSchema = ZRecipientIdentifierTypesSchema.min(1).refine(
  (types) => new Set(types).size === types.length,
  {
    message: 'Identifier types must be unique',
  },
);

/**
 * Signing order for a recipient, for use in request schemas.
 *
 * Response schemas intentionally do not use this: existing rows may hold values
 * that predate the constraint, and reads must not fail because of it.
 */
export const ZRecipientSigningOrderSchema = z
  .number()
  .int('Signing order must be an integer')
  .min(0, 'Signing order must be equal to or greater than 0');
