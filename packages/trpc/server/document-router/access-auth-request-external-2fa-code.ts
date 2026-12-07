import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { requestExternal2FACodeRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limits';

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

    assertRateLimit(
      await requestExternal2FACodeRateLimit.check({
        ip: ctx.metadata.requestMetadata.ipAddress ?? 'unknown',
        identifier: token,
      }),
    );

    return await External2FA.requestCode({
      token,
      requestMetadata: ctx.metadata.requestMetadata,
    });
  });
