import { ZRecipientAccessAuthTypesSchema, ZRecipientActionAuthTypesSchema } from '@documenso/lib/types/document-auth';
import {
  ZEnvelopeRecipientLiteSchema,
  ZRecipientEmailSchema,
  ZRecipientSigningOrderSchema,
} from '@documenso/lib/types/recipient';
import { ZRecipientIdentifierTypeSchema } from '@documenso/lib/types/recipient-identifier';
import { RecipientRole } from '@prisma/client';
import { z } from 'zod';

import type { TrpcRouteMeta } from '../../trpc';

export const createEnvelopeRecipientsMeta: TrpcRouteMeta = {
  openapi: {
    method: 'POST',
    path: '/envelope/recipient/create-many',
    summary: 'Create envelope recipients',
    description: 'Create multiple recipients for an envelope',
    tags: ['Envelope Recipients'],
  },
};

export const ZCreateEnvelopeRecipientSchema = z.object({
  email: ZRecipientEmailSchema.optional().describe(
    'Deprecated, use `identifierType` and `identifierValue` instead. Identifies the recipient by email when `identifierType` and `identifierValue` are not provided.',
  ),
  identifierType: ZRecipientIdentifierTypeSchema.optional().describe(
    '`email` or `phone`. Send together with `identifierValue`. Required unless `email` is provided.',
  ),
  identifierValue: z
    .string()
    .optional()
    .describe(
      'The email address, or the phone number in E.164 format (e.g. +61412345678). Send together with `identifierType`.',
    ),
  name: z.string().max(255),
  role: z.nativeEnum(RecipientRole),
  signingOrder: ZRecipientSigningOrderSchema.optional(),
  accessAuth: z.array(ZRecipientAccessAuthTypesSchema).default([]).optional(),
  actionAuth: z.array(ZRecipientActionAuthTypesSchema).default([]).optional(),
});

export const ZCreateEnvelopeRecipientsRequestSchema = z.object({
  envelopeId: z.string(),
  data: ZCreateEnvelopeRecipientSchema.array(),
});

export const ZCreateEnvelopeRecipientsResponseSchema = z.object({
  data: ZEnvelopeRecipientLiteSchema.array(),
});

export type TCreateEnvelopeRecipientsRequest = z.infer<typeof ZCreateEnvelopeRecipientsRequestSchema>;
export type TCreateEnvelopeRecipientsResponse = z.infer<typeof ZCreateEnvelopeRecipientsResponseSchema>;
