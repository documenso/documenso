import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { assertRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limit-middleware';
import { testExternal2FAEndpointRateLimit } from '@documenso/lib/server-only/rate-limit/rate-limits';
import { assertTeamManager } from '@documenso/lib/server-only/team/assert-team-manager';
import { Webhook } from '@documenso/lib/server-only/webhooks/v2/webhook';

import { authenticatedProcedure } from '../trpc';
import { ZTestExternal2FAEndpointResponseSchema } from './test-external-2fa-endpoint.types';

export const testExternal2FAEndpointRoute = authenticatedProcedure
  .output(ZTestExternal2FAEndpointResponseSchema)
  .mutation(async ({ ctx }) => {
    ctx.logger.info({
      input: {
        teamId: ctx.teamId,
      },
    });

    assertRateLimit(
      await testExternal2FAEndpointRateLimit.check({
        ip: ctx.metadata.requestMetadata.ipAddress ?? 'unknown',
        identifier: String(ctx.teamId),
      }),
    );

    await assertTeamManager({
      teamId: ctx.teamId,
      userId: ctx.user.id,
    });

    const webhook = await External2FA.findWebhook({
      teamId: ctx.teamId,
      includeDisabled: true,
    });

    if (!webhook) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'External 2FA endpoint not found',
      });
    }

    // The recipient ID 0 and the code 000000 belong to no one, so a receiver cannot mistake the sample for a real request.
    const { success, responseCode } = await Webhook.sendSync({
      webhook,
      type: External2FA.EVENT_TYPE,
      data: {
        envelopeId: 'envelope_test',
        recipientId: 0,
        code: '000000',
        expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      },
      timeoutMs: External2FA.DELIVERY_TIMEOUT_MS,
    });

    return {
      success,
      responseCode,
    };
  });
