import { expect, test } from '@playwright/test';
import { getContentCountForPage, getFieldCountForPage, getPageCanvas } from '../fixtures/contents';
import { clickAddMyselfButton, openDocumentEnvelopeEditor } from '../fixtures/envelope-editor';
import { isKonvaNodeVisibleForPage } from '../fixtures/konva';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await openDocumentEnvelopeEditor(page);
  await clickAddMyselfButton(page);
  await page.getByTestId('envelope-editor-mobile-step-addFields').tap();
});

test('a mobile palette selection places one item on the next canvas tap', async ({ page }) => {
  const canvas = getPageCanvas(page);
  await expect(canvas).toBeVisible();

  const openFieldsPanel = page.getByRole('button', { name: 'Add field', exact: true, expanded: false });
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
  await expect(page.getByRole('button', { name: 'Add content', exact: true })).toBeVisible();
});

test('mobile view options control the PDF zoom and field visibility', async ({ page }) => {
  const canvas = getPageCanvas(page);
  await page.getByRole('button', { name: 'Add field', exact: true }).tap();
  await page.getByRole('button', { name: 'Signature', exact: true }).tap();
  await canvas.tap({ position: { x: 120, y: 120 } });
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.field-group')).toBe(true);

  const canvasWidth = () => canvas.evaluate((el) => el.getBoundingClientRect().width);
  const originalWidth = await canvasWidth();
  const viewOptions = page.getByRole('button', { name: 'View options' });
  const options = page.getByRole('dialog', { name: 'View options' });

  await expect(page.getByRole('button', { name: 'Zoom in' })).toBeHidden();
  await viewOptions.tap();
  await options.getByRole('button', { name: 'Zoom in' }).tap();
  await expect.poll(canvasWidth).toBeGreaterThan(originalWidth);
  await options.getByTitle('Reset zoom').tap();
  await expect.poll(canvasWidth).toBe(originalWidth);

  await options.getByRole('switch', { name: 'Show fields' }).tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.field-group')).toBe(false);
  await page.keyboard.press('Escape');
  await expect(options).toBeHidden();
  await viewOptions.tap();
  await expect(options.getByRole('switch', { name: 'Show fields' })).not.toBeChecked();
  await options.getByRole('switch', { name: 'Show fields' }).tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.field-group')).toBe(true);
});
