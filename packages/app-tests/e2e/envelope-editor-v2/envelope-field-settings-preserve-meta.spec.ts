import { nanoid } from '@documenso/lib/universal/id';
import { prisma } from '@documenso/prisma';
import { seedBlankDocument } from '@documenso/prisma/seed/documents';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, type Page, test } from '@playwright/test';
import { FieldType } from '@prisma/client';
import type Konva from 'konva';

import { apiSignin } from '../fixtures/authentication';
import { clickEnvelopeEditorStep } from '../fixtures/envelope-editor';
import { getKonvaElementCountForPage } from '../fixtures/konva';

const NAME_FIELD = {
  page: 1,
  positionX: 10,
  positionY: 10,
  width: 20,
  height: 5,
};

/**
 * Click the centre of the only field rendered on the page.
 */
const selectOnlyFieldOnCanvas = async (root: Page, pageNumber: number) => {
  const canvas = root.locator('.konva-container canvas').first();
  await expect(canvas).toBeVisible();

  await expect.poll(() => getKonvaElementCountForPage(root, pageNumber, '.field-group')).toBe(1);

  const fieldCenter = await root.evaluate(
    ({ pageNumber }) => {
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
      const konva: typeof Konva = (window as unknown as { Konva: typeof Konva }).Konva;

      const stage = konva.stages.find((currentStage) => currentStage.attrs.id === `page-${pageNumber}`);
      const fieldGroup = stage?.find('.field-group')[0];

      if (!fieldGroup) {
        throw new Error(`No field group found on page ${pageNumber}`);
      }

      const rect = fieldGroup.getClientRect({ skipStroke: true, skipShadow: true });

      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    },
    { pageNumber },
  );

  // Use force:true to bypass any floating action toolbar buttons that may intercept clicks.
  await canvas.click({ position: fieldCenter, force: true });
};

test.describe('document editor', () => {
  test('selecting a field keeps field meta its settings form does not expose', async ({ page }) => {
    const { user, team } = await seedUser();
    const document = await seedBlankDocument(user, team.id, { internalVersion: 2 });

    const envelopeItem = await prisma.envelopeItem.findFirstOrThrow({ where: { envelopeId: document.id } });

    // Seeded before the editor opens, otherwise its autosave syncs the recipients it
    // loaded (none) and removes this one along with the field.
    const recipient = await prisma.recipient.create({
      data: {
        envelopeId: document.id,
        email: user.email,
        name: user.name ?? '',
        token: nanoid(),
      },
    });

    // The Name form has no overflow control, so this value can only come from the API.
    const field = await prisma.field.create({
      data: {
        ...NAME_FIELD,
        envelopeId: document.id,
        envelopeItemId: envelopeItem.id,
        recipientId: recipient.id,
        type: FieldType.NAME,
        customText: '',
        inserted: false,
        fieldMeta: { type: 'name', overflow: 'horizontal' },
      },
    });

    await apiSignin({
      page,
      email: user.email,
      redirectPath: `/t/${team.url}/documents/${document.id}/edit?step=addFields`,
    });

    await selectOnlyFieldOnCanvas(page, NAME_FIELD.page);

    await expect(page.getByRole('heading', { name: 'Name Settings' })).toBeVisible();
    await expect(page.locator('[data-testid="field-form-fontSize"]')).toBeVisible();

    // Changing step flushes the autosave.
    await clickEnvelopeEditorStep(page, 'upload');
    await expect(page.getByRole('heading', { name: 'Recipients' })).toBeVisible();

    const persistedField = await prisma.field.findUniqueOrThrow({ where: { id: field.id } });

    expect(persistedField.fieldMeta).toMatchObject({ type: 'name', overflow: 'horizontal' });
  });
});
