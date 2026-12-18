import { expect, test } from '@playwright/test';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import {
  clickSigningField,
  getCompleteButton,
  openSigningPage,
  setupTypedSignature,
} from '../fixtures/envelope-signing';

test('signers can reach the confirmation buttons with a long unbroken title on mobile', async ({ page, request }) => {
  const title = 'W'.repeat(255);
  const { envelope, distributeResult } = await apiSeedPendingDocument(request, { title });
  const canvas = await openSigningPage(page, `/sign/${distributeResult.recipients[0].token}`);

  await setupTypedSignature(page);
  await clickSigningField(canvas, envelope.fields[0]);

  await page.setViewportSize({ width: 375, height: 500 });
  await getCompleteButton(page).click();

  const dialog = page.getByRole('dialog', { name: 'Are you sure?' });
  await expect(dialog.getByText(title, { exact: true })).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);

  const sign = dialog.getByRole('button', { name: 'Sign', exact: true });
  await sign.scrollIntoViewIfNeeded();
  await expect(sign).toBeInViewport({ ratio: 1 });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
});
