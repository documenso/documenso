import { expect, test } from '@playwright/test';
import { getContentCountForPage, getFieldCountForPage, getPageCanvas } from '../fixtures/contents';
import {
  addEnvelopeItemPdf,
  clickAddMyselfButton,
  getEnvelopeItemTitleInputs,
  openDocumentEnvelopeEditor,
} from '../fixtures/envelope-editor';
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
  await expect(page.getByRole('dialog', { name: 'Add to document' })).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Tap the page to place “Signature”' })).toBeVisible();
  await expect(page.getByText('Signature', { exact: true })).toBeHidden();
  expect(await getFieldCountForPage(page)).toBe(0);
  await canvas.tap({ position: { x: 120, y: 120 } });
  await expect.poll(() => getFieldCountForPage(page)).toBe(1);

  await openFieldsPanel.tap();
  await page.getByRole('tab', { name: 'Contents' }).tap();
  await page.getByRole('button', { name: 'Rectangle', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Add Content' })).toBeHidden();
  await expect(page.getByText('Rectangle', { exact: true })).toBeHidden();
  expect(await getContentCountForPage(page)).toBe(0);
  await canvas.tap({ position: { x: 150, y: 220 } });
  await expect.poll(() => getContentCountForPage(page)).toBe(1);
  await expect(openFieldsPanel).toBeVisible();

  const contents = page.getByRole('group', { name: 'PDF viewer controls' }).getByRole('button', { name: 'Contents' });
  await contents.tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.content-group')).toBe(false);
  await contents.tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.content-group')).toBe(true);
});

test('a placement tap on an existing field still places the item', async ({ page }) => {
  const canvas = getPageCanvas(page);
  await expect(canvas).toBeVisible();

  const addField = page.getByRole('button', { name: 'Add field', exact: true });
  const position = { x: 120, y: 120 };

  await addField.tap();
  await page.getByRole('button', { name: 'Signature', exact: true }).tap();
  await canvas.tap({ position });
  await expect.poll(() => getFieldCountForPage(page)).toBe(1);

  // Konva cancels a touch which starts on a field, so the browser sends no mouse events for this tap.
  await addField.tap();
  await page.getByRole('button', { name: 'Date', exact: true }).tap();
  await canvas.tap({ position });
  await expect.poll(() => getFieldCountForPage(page)).toBe(2);
});

test('mobile viewer controls can be used during field placement', async ({ page }) => {
  const canvas = getPageCanvas(page);
  await expect(canvas).toBeVisible();
  const canvasWidth = () => canvas.evaluate((el) => el.getBoundingClientRect().width);
  const originalWidth = await canvasWidth();
  const viewer = page.getByRole('group', { name: 'PDF viewer controls' });
  const addField = page.getByRole('button', { name: 'Add field', exact: true });

  await addField.tap();
  await page.getByRole('button', { name: 'Signature', exact: true }).tap();
  await viewer.getByRole('button', { name: 'Zoom in' }).tap();
  await expect.poll(canvasWidth).toBeGreaterThan(originalWidth);
  await viewer.getByTitle('Reset zoom').tap();
  await expect.poll(canvasWidth).toBe(originalWidth);

  await page.getByRole('combobox').tap();
  await expect(page.getByRole('option').first()).toBeVisible();
  await canvas.tap({ position: { x: 320, y: 400 } });
  await expect(page.getByRole('option')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  expect(await getFieldCountForPage(page)).toBe(0);

  await page.getByRole('combobox').tap();
  await page.getByRole('option').first().tap();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  expect(await getFieldCountForPage(page)).toBe(0);
  await canvas.tap({ position: { x: 10, y: 10 } });
  await expect.poll(() => getFieldCountForPage(page)).toBe(1);

  const fields = viewer.getByRole('button', { name: 'Fields', exact: true });
  await fields.tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.field-group')).toBe(false);
  await fields.tap();
  await expect.poll(() => isKonvaNodeVisibleForPage(page, 1, '.field-group')).toBe(true);

  await addField.tap();
  await page.getByRole('button', { name: 'Date', exact: true }).tap();
  await page.getByRole('button', { name: 'Cancel' }).tap();
  await canvas.tap({ position: { x: 180, y: 240 } });
  expect(await getFieldCountForPage(page)).toBe(1);
});

test('mobile document cards switch PDFs directly and open the matching edit dialog', async ({ page }) => {
  await page.getByTestId('envelope-editor-mobile-step-upload').tap();
  const titles = getEnvelopeItemTitleInputs(page);
  const firstTitle = await titles.first().inputValue();
  const secondTitle = 'Second document with a long filename.pdf';
  await addEnvelopeItemPdf(page, secondTitle);
  await expect(titles.nth(1)).toHaveValue(secondTitle);

  await page.getByTestId('envelope-editor-mobile-step-addFields').tap();
  const row = page.getByRole('group', { name: 'Documents', exact: true });
  const firstDocument = row.getByTitle(firstTitle, { exact: true });
  const secondDocument = row.getByTitle(secondTitle, { exact: true });
  const addField = row.getByRole('button', { name: 'Add field', exact: true });
  await expect(firstDocument).toHaveAttribute('aria-pressed', 'true');
  await expect(getPageCanvas(page)).toBeVisible();
  const addFieldBefore = await addField.boundingBox();
  const cardsBottom = await firstDocument.evaluate((button) => button.getBoundingClientRect().bottom);
  const pdfLeft = await getPageCanvas(page).evaluate((canvas) => canvas.getBoundingClientRect().left);
  expect(addFieldBefore?.y).toBeGreaterThan(cardsBottom);
  expect(addFieldBefore?.x).toBeCloseTo(pdfLeft, 0);

  await secondDocument.tap();
  await expect(secondDocument).toHaveAttribute('aria-pressed', 'true');
  await expect(secondDocument).toContainText('0 Fields');
  await expect(firstDocument).toHaveAttribute('aria-pressed', 'false');
  expect(await addField.boundingBox()).toEqual(addFieldBefore);

  await page.setViewportSize({ width: 320, height: 640 });
  await expect(addField).toBeInViewport({ ratio: 1 });
  const rowBefore = await row.boundingBox();
  await page.getByRole('button', { name: 'Zoom in' }).tap();
  await page.getByRole('button', { name: 'Zoom in' }).tap();
  const scroller = page
    .locator('[data-pdf-content]')
    .locator('xpath=ancestor::div[contains(@class,"overflow-auto")][1]');
  await scroller.evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await row.boundingBox()).toEqual(rowBefore);
  await expect(addField).toBeInViewport();

  await page.getByTitle('Reset zoom').tap();
  await addField.tap();
  await page.getByRole('button', { name: 'Signature', exact: true }).tap();
  await getPageCanvas(page).tap({ position: { x: 120, y: 120 } });
  await expect(secondDocument).toContainText('1 Field');
  await expect(secondDocument).toBeInViewport({ ratio: 0.95 });

  await row.getByRole('button', { name: `Edit ${firstTitle}`, exact: true }).tap();
  const editDialog = page.getByRole('dialog', { name: 'Edit Item' });
  await expect(editDialog.getByTestId('envelope-item-edit-title-input')).toHaveValue(firstTitle);
  await editDialog.getByRole('button', { name: 'Close', exact: true }).tap();
  await expect(secondDocument).toHaveAttribute('aria-pressed', 'true');
  await firstDocument.tap();
  await expect(firstDocument).toHaveAttribute('aria-pressed', 'true');
  await expect(firstDocument).toContainText('0 Fields');
});
