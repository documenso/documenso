import { z } from 'zod';

import { ZWebhookUrlSchema } from './schema';

export const ZUpdateExternal2FAEndpointRequestSchema = z.object({
  data: z.object({
    webhookUrl: ZWebhookUrlSchema,
  }),
});

export const ZUpdateExternal2FAEndpointResponseSchema = z.void();

export type TUpdateExternal2FAEndpointRequest = z.infer<typeof ZUpdateExternal2FAEndpointRequestSchema>;
