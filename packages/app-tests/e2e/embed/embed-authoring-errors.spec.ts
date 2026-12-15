import { createEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/create-embedding-presign-token';
import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { mapSecondaryIdToTemplateId } from '@documenso/lib/utils/envelope';
import { seedBlankTemplate } from '@documenso/prisma/seed/templates';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';

const createPresignToken = async (user: { id: number }, team: { id: number }, scope: string) => {
  const { token: apiToken } = await createApiToken({
    userId: user.id,
    teamId: team.id,
    tokenName: 'e2e-embed-authoring-errors',
    expiresIn: null,
  });

  const { token } = await createEmbeddingPresignToken({
    apiToken,
    scope,
  });

  return token;
};

const embedHash = btoa(encodeURIComponent(JSON.stringify({ features: {}, onlyEditFields: true })));

test('does not open a V2 template in the V1 template editor', async ({ page }) => {
  const { user, team } = await seedUser();

  const template = await seedBlankTemplate(user, team.id, {
    createTemplateOptions: {
      internalVersion: 2,
    },
  });

  const templateId = mapSecondaryIdToTemplateId(template.secondaryId);

  const presignToken = await createPresignToken(user, team, `templateId:${templateId}`);

  await page.goto(`/embed/v1/authoring/template/edit/${templateId}?token=${presignToken}#${embedHash}`);

  await expect(page).toHaveURL(/\/embed\/v1\/authoring\/error\/version-mismatch/);
  await expect(page.getByRole('heading', { name: 'Editor version mismatch' })).toBeVisible();
});

test('rejects a presign token scoped to a different template', async ({ page }) => {
  const { user, team } = await seedUser();

  const template = await seedBlankTemplate(user, team.id);
  const otherTemplate = await seedBlankTemplate(user, team.id);

  const templateId = mapSecondaryIdToTemplateId(template.secondaryId);
  const otherTemplateId = mapSecondaryIdToTemplateId(otherTemplate.secondaryId);

  const presignToken = await createPresignToken(user, team, `templateId:${otherTemplateId}`);

  await page.goto(`/embed/v1/authoring/template/edit/${templateId}?token=${presignToken}#${embedHash}`);

  await expect(page).toHaveURL(/\/embed\/v1\/authoring\/error\/invalid-token/);
  await expect(page.getByRole('heading', { name: 'Invalid presign token' })).toBeVisible();
});
