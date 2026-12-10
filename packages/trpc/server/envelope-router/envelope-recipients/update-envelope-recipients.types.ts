import { ZRecipientAccessAuthTypesSchema, ZRecipientActionAuthTypesSchema } from '@documenso/lib/types/document-auth';
import {
  ZRecipientEmailSchema,
  ZRecipientLiteSchema,
  ZRecipientSigningOrderSchema,
} from '@documenso/lib/types/recipient';
import { ZRecipientIdentifierTypeSchema } from '@documenso/lib/types/recipient-identifier';
import { RecipientRole } from '@prisma/client';
import { z } from 'zod';

import type { TrpcRouteMeta } from '../../trpc';
import { ZCreateEnvelopeRecipientSchema } from './create-envelope-recipients.types';

export const updateEnvelopeRecipientsMeta: TrpcRouteMeta = {
  openapi: {
    method: 'POST',
    path: '/envelope/recipient/update-many',
    summary: 'Update envelope recipients',
    description: 'Update multiple recipients for an envelope',
    tags: ['Envelope Recipients'],
  },
};

export const ZUpdateEnvelopeRecipientSchema = z.object({
  id: z.number().describe('The ID of the recipient to update.'),
  email: ZRecipientEmailSchema.optional().describe(
    'Deprecated, use `identifierType` and `identifierValue` instead. Sets the recipient to be identified by this email when `identifierType` and `identifierValue` are not provided.',
  ),
  identifierType: ZRecipientIdentifierTypeSchema.optional().describe(
    '`email` or `phone`. Send together with `identifierValue`.',
  ),
  identifierValue: ZCreateEnvelopeRecipientSchema.shape.identifierValue,
  name: z.string().max(255).optional(),
  role: z.nativeEnum(RecipientRole).optional(),
  signingOrder: ZRecipientSigningOrderSchema.optional(),
  accessAuth: z.array(ZRecipientAccessAuthTypesSchema).default([]).optional(),
  actionAuth: z.array(ZRecipientActionAuthTypesSchema).default([]).optional(),
});

export const ZUpdateEnvelopeRecipientsRequestSchema = z.object({
  envelopeId: z.string(),
  data: ZUpdateEnvelopeRecipientSchema.array(),
});

export const ZUpdateEnvelopeRecipientsResponseSchema = z.object({
  data: ZRecipientLiteSchema.array(),
});

export type TUpdateEnvelopeRecipientsRequest = z.infer<typeof ZUpdateEnvelopeRecipientsRequestSchema>;
export type TUpdateEnvelopeRecipientsResponse = z.infer<typeof ZUpdateEnvelopeRecipientsResponseSchema>;
