import { z } from 'zod';

export const ZGetExternal2FAEndpointResponseSchema = z
  .object({
    id: z.string(),
    webhookUrl: z.string(),
    createdAt: z.date(),
  })
  .nullable();

export type TGetExternal2FAEndpointResponse = z.infer<typeof ZGetExternal2FAEndpointResponseSchema>;
