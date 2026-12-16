import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { assertTeamManager } from '@documenso/lib/server-only/team/assert-team-manager';

import { authenticatedProcedure } from '../trpc';
import { ZGetExternal2FAEndpointResponseSchema } from './get-external-2fa-endpoint.types';

export const getExternal2FAEndpointRoute = authenticatedProcedure
  .output(ZGetExternal2FAEndpointResponseSchema)
  .query(async ({ ctx }) => {
    await assertTeamManager({
      teamId: ctx.teamId,
      userId: ctx.user.id,
    });

    const webhook = await External2FA.findWebhook({
      teamId: ctx.teamId,
      includeDisabled: true,
    });

    if (!webhook) {
      return null;
    }

    // The signing secret is only returned when the endpoint is created.
    return {
      id: webhook.id,
      webhookUrl: webhook.webhookUrl,
      createdAt: webhook.createdAt,
    };
  });
