import { buildTeamWhereQuery } from '@documenso/lib/utils/teams';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, Prisma } from '@prisma/client';

import type { TRecipientIdentifierType } from '../../types/recipient-identifier';
import { isRecipientEmailEqual } from '../../utils/recipients';

export type GetRecipientSuggestionsOptions = {
  userId: number;
  teamId: number;
  query: string;
  identifierType?: TRecipientIdentifierType;
};

export const getRecipientSuggestions = async ({
  userId,
  teamId,
  query,
  identifierType,
}: GetRecipientSuggestionsOptions) => {
  const trimmedQuery = query.trim();

  const nameEmailFilter = trimmedQuery
    ? {
        OR: [
          {
            name: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
          {
            email: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
        ],
      }
    : {};

  const nameIdentifierFilter = trimmedQuery
    ? {
        OR: [
          {
            name: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
          {
            identifierValue: {
              contains: trimmedQuery,
              mode: Prisma.QueryMode.insensitive,
            },
          },
        ],
      }
    : {};

  const recipients = await prisma.recipient.findMany({
    where: {
      envelope: {
        type: EnvelopeType.DOCUMENT,
        team: buildTeamWhereQuery({ teamId, userId }),
      },
      identifierType,
      ...nameIdentifierFilter,
    },
    select: {
      name: true,
      identifierType: true,
      identifierValue: true,
      envelope: {
        select: {
          createdAt: true,
        },
      },
    },
    distinct: ['identifierValue'],
    orderBy: {
      envelope: {
        createdAt: 'desc',
      },
    },
    take: 5,
  });

  // Team members are only known by their email.
  if (teamId && identifierType !== 'phone') {
    const teamMembers = await prisma.organisationMember.findMany({
      where: {
        user: {
          ...nameEmailFilter,
          NOT: { id: userId },
        },
        organisationGroupMembers: {
          some: {
            group: {
              teamGroups: {
                some: { teamId },
              },
            },
          },
        },
      },
      include: {
        user: {
          select: {
            email: true,
            name: true,
          },
        },
      },
      take: 5,
    });

    const uniqueTeamMember = teamMembers.find(
      (member) => !recipients.some((recipient) => isRecipientEmailEqual(recipient, member.user.email)),
    );

    if (uniqueTeamMember) {
      const teamMemberSuggestion = {
        name: uniqueTeamMember.user.name,
        identifierType: 'email' as const,
        identifierValue: uniqueTeamMember.user.email,
      };

      const allSuggestions = [...recipients.slice(0, 4), teamMemberSuggestion];

      return allSuggestions;
    }
  }

  return recipients;
};
