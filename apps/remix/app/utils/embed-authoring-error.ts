import { z } from 'zod';

export const ZEmbedAuthoringErrorReasonSchema = z.enum([
  'invalid-token',
  'not-found',
  'invalid-id',
  'version-mismatch',
]);

export type TEmbedAuthoringErrorReason = z.infer<typeof ZEmbedAuthoringErrorReasonSchema>;

export type TEmbedAuthoringVersion = 'v1' | 'v2';

export const getEmbedAuthoringErrorPath = (version: TEmbedAuthoringVersion, reason: TEmbedAuthoringErrorReason) =>
  `/embed/${version}/authoring/error/${reason}`;
