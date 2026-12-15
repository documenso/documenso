import { prisma } from '@documenso/prisma';

import { TEAM_MEMBER_ROLE_PERMISSIONS_MAP } from '../../constants/teams';
import { WEBHOOK_VERSION } from '../../types/webhook-v2';
import { buildTeamWhereQuery } from '../../utils/teams';

export type DeleteWebhookByIdOptions = {
  id: string;
  userId: number;
  teamId: number;
};

export const deleteWebhookById = async ({ id, userId, teamId }: DeleteWebhookByIdOptions) => {
  return await prisma.webhook.delete({
    where: {
      id,
      version: WEBHOOK_VERSION.V1,
      team: buildTeamWhereQuery({
        teamId,
        userId,
        roles: TEAM_MEMBER_ROLE_PERMISSIONS_MAP['MANAGE_TEAM'],
      }),
    },
  });
};
