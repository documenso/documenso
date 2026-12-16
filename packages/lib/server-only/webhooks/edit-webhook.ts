import { prisma } from '@documenso/prisma';
import type { Prisma } from '@prisma/client';

import { TEAM_MEMBER_ROLE_PERMISSIONS_MAP } from '../../constants/teams';
import { WEBHOOK_VERSION } from '../../types/webhook-v2';
import { buildTeamWhereQuery } from '../../utils/teams';

export type EditWebhookOptions = {
  id: string;
  data: Omit<Prisma.WebhookUpdateInput, 'id' | 'userId' | 'teamId'>;
  userId: number;
  teamId: number;
};

export const editWebhook = async ({ id, data, userId, teamId }: EditWebhookOptions) => {
  return await prisma.webhook.update({
    where: {
      id,
      // Version 2 webhooks keep a generated secret and their own events, so they are never edited here.
      version: WEBHOOK_VERSION.V1,
      team: buildTeamWhereQuery({
        teamId,
        userId,
        roles: TEAM_MEMBER_ROLE_PERMISSIONS_MAP['MANAGE_TEAM'],
      }),
    },
    data: {
      ...data,
    },
  });
};
