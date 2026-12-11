import { z } from 'zod';

import { ZWebhookUrlSchema } from './schema';

export const ZCreateExternal2FAEndpointRequestSchema = z.object({
  webhookUrl: ZWebhookUrlSchema,
});

export const ZCreateExternal2FAEndpointResponseSchema = z.object({
  id: z.string(),
  webhookUrl: z.string(),
  secret: z.string(),
});

export type TCreateExternal2FAEndpointRequest = z.infer<typeof ZCreateExternal2FAEndpointRequestSchema>;
export type TCreateExternal2FAEndpointResponse = z.infer<typeof ZCreateExternal2FAEndpointResponseSchema>;
