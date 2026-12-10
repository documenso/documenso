import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { assertTeamManager } from '@documenso/lib/server-only/team/assert-team-manager';
import { Webhook } from '@documenso/lib/server-only/webhooks/v2/webhook';

import { authenticatedProcedure } from '../trpc';
import {
  ZUpdateExternal2FAEndpointRequestSchema,
  ZUpdateExternal2FAEndpointResponseSchema,
} from './update-external-2fa-endpoint.types';

export const updateExternal2FAEndpointRoute = authenticatedProcedure
  .input(ZUpdateExternal2FAEndpointRequestSchema)
  .output(ZUpdateExternal2FAEndpointResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { data } = input;

    ctx.logger.info({
      input: {
        teamId: ctx.teamId,
      },
    });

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

    await Webhook.updateUrl({
      id: webhook.id,
      webhookUrl: data.webhookUrl,
    });
  });
