import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { assertTeamManager } from '@documenso/lib/server-only/team/assert-team-manager';
import { Webhook } from '@documenso/lib/server-only/webhooks/v2/webhook';

import { authenticatedProcedure } from '../trpc';
import {
  ZCreateExternal2FAEndpointRequestSchema,
  ZCreateExternal2FAEndpointResponseSchema,
} from './create-external-2fa-endpoint.types';

export const createExternal2FAEndpointRoute = authenticatedProcedure
  .input(ZCreateExternal2FAEndpointRequestSchema)
  .output(ZCreateExternal2FAEndpointResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { webhookUrl } = input;

    ctx.logger.info({
      input: {
        teamId: ctx.teamId,
      },
    });

    await assertTeamManager({
      teamId: ctx.teamId,
      userId: ctx.user.id,
    });

    const webhook = await Webhook.create({
      teamId: ctx.teamId,
      userId: ctx.user.id,
      webhookUrl,
      events: [External2FA.EVENT_TYPE],
    });

    return {
      id: webhook.id,
      webhookUrl: webhook.webhookUrl,
      secret: webhook.secret ?? '',
    };
  });
