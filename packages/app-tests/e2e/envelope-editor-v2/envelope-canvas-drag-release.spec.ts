import { expect, test } from '@playwright/test';

import { getCanvasBox, getFieldCountForPage, getPageCanvas } from '../fixtures/contents';
import {
  clickAddMyselfButton,
  clickEnvelopeEditorStep,
  openDocumentEnvelopeEditor,
  placeFieldOnCanvas,
} from '../fixtures/envelope-editor';
import { getKonvaNodeClientRectForPage } from '../fixtures/konva';

/**
 * Konva finishes a drag from a `mouseup` listener on `window`. The viewer toolbar
 * floats over the page, so a drag can be released on it, and a control there which
 * stopped that event left the drag running: the field stayed attached to the
 * pointer and the move was thrown away on the next click.
 */

test('a field dragged onto the viewer toolbar is dropped there', async ({ page }) => {
  await openDocumentEnvelopeEditor(page);
  await clickAddMyselfButton(page);
  await clickEnvelopeEditorStep(page, 'addFields');
  await expect(getPageCanvas(page)).toBeVisible();

  await placeFieldOnCanvas(page, 'Signature', { x: 300, y: 300 });
  await expect.poll(() => getFieldCountForPage(page)).toBe(1);
  await expect(page.getByTestId('envelope-canvas-action-bar')).toBeVisible();

  const getFieldRect = async () => await getKonvaNodeClientRectForPage(page, 1, '.field-group');

  const canvas = await getCanvasBox(page);
  const toolbar = await page.getByRole('group', { name: 'PDF viewer controls' }).boundingBox();
  const placedRect = await getFieldRect();

  if (!toolbar) {
    throw new Error('The viewer toolbar is not rendered');
  }

  await page.mouse.move(
    canvas.x + placedRect.x + placedRect.width / 2,
    canvas.y + placedRect.y + placedRect.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(toolbar.x + toolbar.width / 2, toolbar.y + toolbar.height / 2, { steps: 12 });
  await page.mouse.up();

  // The action bar stays hidden for as long as a drag is in progress.
  await expect(page.getByTestId('envelope-canvas-action-bar')).toBeVisible();

  const droppedRect = await getFieldRect();
  expect(droppedRect.y).toBeGreaterThan(placedRect.y);

  // With no button held, the field must not follow the pointer back.
  await page.mouse.move(canvas.x + 300, canvas.y + 300, { steps: 6 });

  const restingRect = await getFieldRect();
  expect(restingRect.x).toBeCloseTo(droppedRect.x, 0);
  expect(restingRect.y).toBeCloseTo(droppedRect.y, 0);
});
