import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';

import { procedure } from '../trpc';
import {
  ZAccessAuthRequestExternal2FACodeRequestSchema,
  ZAccessAuthRequestExternal2FACodeResponseSchema,
} from './access-auth-request-external-2fa-code.types';

export const accessAuthRequestExternal2FACodeRoute = procedure
  .input(ZAccessAuthRequestExternal2FACodeRequestSchema)
  .output(ZAccessAuthRequestExternal2FACodeResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { token } = input;

    return await External2FA.requestCode({
      token,
      requestMetadata: ctx.metadata.requestMetadata,
    });
  });
