import { expect, test } from '@playwright/test';
import { getContentCountForPage, getFieldCountForPage, getPageCanvas } from '../fixtures/contents';
import { clickAddMyselfButton, openDocumentEnvelopeEditor } from '../fixtures/envelope-editor';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('a mobile palette selection places one item on the next canvas tap', async ({ page }) => {
  await openDocumentEnvelopeEditor(page);
  await clickAddMyselfButton(page);
  await page.getByTestId('envelope-editor-mobile-step-addFields').tap();

  const canvas = getPageCanvas(page);
  await expect(canvas).toBeVisible();

  const openFieldsPanel = page.getByRole('button', { name: 'Fields', exact: true, expanded: false });
  await openFieldsPanel.tap();
  await page.getByRole('button', { name: 'Signature', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Add Fields' })).toBeHidden();
  expect(await getFieldCountForPage(page)).toBe(0);
  await canvas.tap({ position: { x: 120, y: 120 } });
  await expect.poll(() => getFieldCountForPage(page)).toBe(1);

  await openFieldsPanel.tap();
  await page.getByRole('tab', { name: 'Contents' }).tap();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Add Content' })).toBeHidden();
  expect(await getContentCountForPage(page)).toBe(0);
  await canvas.tap({ position: { x: 150, y: 220 } });
  await expect.poll(() => getContentCountForPage(page)).toBe(1);
});
