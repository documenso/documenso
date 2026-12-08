import { z } from 'zod';

export const ZAccessAuthRequestExternal2FACodeRequestSchema = z.object({
  token: z.string().min(1),
});

export const ZAccessAuthRequestExternal2FACodeResponseSchema = z.object({
  expiresAt: z.date(),
});

export type TAccessAuthRequestExternal2FACodeRequest = z.infer<typeof ZAccessAuthRequestExternal2FACodeRequestSchema>;
export type TAccessAuthRequestExternal2FACodeResponse = z.infer<typeof ZAccessAuthRequestExternal2FACodeResponseSchema>;
