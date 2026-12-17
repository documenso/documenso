import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { createTeam } from '@documenso/lib/server-only/team/create-team';
import { getDocumentDataUrl, getEnvelopeItemPdfUrl } from '@documenso/lib/utils/envelope-download';
import { prisma } from '@documenso/prisma';
import { seedDraftDocument } from '@documenso/prisma/seed/documents';
import { seedTeamMember } from '@documenso/prisma/seed/teams';
import { seedBlankTemplate } from '@documenso/prisma/seed/templates';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';
import type { EnvelopeItem } from '@prisma/client';

import { apiSignin } from '../../../fixtures/authentication';

const createSiblingTeam = async (owner: Awaited<ReturnType<typeof seedUser>>) => {
  const teamUrl = `file-visibility-${owner.user.id}`;

  await createTeam({
    userId: owner.user.id,
    teamName: 'Second team',
    teamUrl,
    organisationId: owner.organisation.id,
    inheritMembers: false,
  });

  return prisma.team.findFirstOrThrow({
    where: {
      url: teamUrl,
    },
  });
};

const getCurrentPdfUrl = (item: EnvelopeItem) =>
  getDocumentDataUrl({
    envelopeId: item.envelopeId,
    envelopeItemId: item.id,
    documentDataId: item.documentDataId,
    token: undefined,
    version: 'current',
  });

test('team member file access respects visibility on all three session routes', async ({ page }) => {
  const owner = await seedUser();
  const member = await seedTeamMember({ teamId: owner.team.id, role: 'MEMBER' });

  await apiSignin({ page, email: member.email, redirectPath: '/api/auth/session' });

  for (const visibility of ['EVERYONE', 'MANAGER_AND_ABOVE', 'ADMIN'] as const) {
    const draft = await seedDraftDocument(owner.user, owner.team.id, [], {
      createDocumentOptions: {
        visibility,
      },
    });

    const envelopeItem = draft.envelopeItems[0];
    const view = getEnvelopeItemPdfUrl({ type: 'view', envelopeItem, token: undefined });
    const download = getEnvelopeItemPdfUrl({ type: 'download', envelopeItem, version: 'original', token: undefined });
    const responses = await Promise.all(
      [view, download, getCurrentPdfUrl(envelopeItem)].map((url) => page.request.get(url)),
    );

    expect(
      responses.map((res) => res.status()),
      visibility,
    ).toEqual(visibility === 'EVERYONE' ? [200, 200, 200] : [403, 403, 404]);
  }
});

test('a manager API token can download manager files and is denied admin-only files', async ({ request }) => {
  const owner = await seedUser();
  const manager = await seedTeamMember({ teamId: owner.team.id, role: 'MANAGER' });
  const { token } = await createApiToken({
    userId: manager.id,
    teamId: owner.team.id,
    tokenName: 'File visibility test',
    expiresIn: null,
  });

  for (const visibility of ['MANAGER_AND_ABOVE', 'ADMIN'] as const) {
    const draft = await seedDraftDocument(owner.user, owner.team.id, [], {
      createDocumentOptions: {
        visibility,
      },
    });

    const response = await request.get(`/api/v2/envelope/item/${draft.envelopeItems[0].id}/download?version=original`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status(), visibility).toBe(visibility === 'ADMIN' ? 404 : 200);
  }
});

test('API downloads stay within the issuing team when both teams share one owner', async ({ request }) => {
  const owner = await seedUser();
  const sibling = await createSiblingTeam(owner);
  const { token } = await createApiToken({
    userId: owner.user.id,
    teamId: owner.team.id,
    tokenName: 'File visibility test',
    expiresIn: null,
  });

  for (const teamId of [owner.team.id, sibling.id]) {
    const draft = await seedDraftDocument(owner.user, teamId, []);

    const response = await request.get(`/api/v2/envelope/item/${draft.envelopeItems[0].id}/download?version=original`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(response.status(), teamId === owner.team.id ? 'same team' : 'different team').toBe(
      teamId === owner.team.id ? 200 : 404,
    );
  }
});

test('organisation templates use the sibling team member role', async ({ page }) => {
  const owner = await seedUser({ inheritMembers: false });
  const sibling = await createSiblingTeam(owner);
  const member = await seedTeamMember({ teamId: sibling.id, role: 'MEMBER' });

  await apiSignin({ page, email: member.email, redirectPath: '/api/auth/session' });

  for (const visibility of ['EVERYONE', 'ADMIN'] as const) {
    const template = await seedBlankTemplate(owner.user, owner.team.id, {
      createTemplateOptions: {
        templateType: 'ORGANISATION',
        visibility,
      },
    });

    const res = await page.request.get(getCurrentPdfUrl(template.envelopeItems[0]));

    expect(res.status(), visibility).toBe(visibility === 'EVERYONE' ? 200 : 404);
  }
});

test('a document owner with the member role can still read their own restricted PDF', async ({ page }) => {
  const owner = await seedUser();
  const member = await seedTeamMember({ teamId: owner.team.id, role: 'MEMBER' });
  const draft = await seedDraftDocument(member, owner.team.id, [], {
    createDocumentOptions: {
      visibility: 'ADMIN',
    },
  });

  await apiSignin({ page, email: member.email, redirectPath: '/api/auth/session' });

  const res = await page.request.get(getCurrentPdfUrl(draft.envelopeItems[0]));

  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/pdf');
});

test('the team email exception preserves member access to team-sent documents', async ({ page }) => {
  const owner = await seedUser({ setTeamEmailAsOwner: true });
  const member = await seedTeamMember({ teamId: owner.team.id, role: 'MEMBER' });
  const draft = await seedDraftDocument(owner.user, owner.team.id, [], {
    createDocumentOptions: {
      visibility: 'ADMIN',
    },
  });

  await apiSignin({ page, email: member.email, redirectPath: '/api/auth/session' });

  const res = await page.request.get(getCurrentPdfUrl(draft.envelopeItems[0]));

  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('application/pdf');
});
