import { seedPendingDocumentWithFullFields } from '@documenso/prisma/seed/documents';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, type Locator, test } from '@playwright/test';
import { FieldType } from '@prisma/client';

const countInkedPixels = async (canvas: Locator) => {
  return await canvas.evaluate((element: HTMLCanvasElement) => {
    const data = element.getContext('2d')?.getImageData(0, 0, element.width, element.height).data;

    return data ? data.filter((value, index) => index % 4 === 3 && value > 0).length : 0;
  });
};

test('[SIGNATURE_PAD]: undo removes a freehand stroke and keeps the earlier tap dots', async ({ page }) => {
  const { user, team } = await seedUser();

  const { recipients } = await seedPendingDocumentWithFullFields({
    owner: user,
    teamId: team.id,
    recipients: ['signature-tap-signer@test.documenso.com'],
    fields: [FieldType.SIGNATURE],
  });

  await page.goto(`/sign/${recipients[0].token}`);
  await page.waitForTimeout(500);

  const signatureButton = page.getByTestId('signature-pad-dialog-button');

  await signatureButton.click();

  await expect(page.getByRole('dialog')).toBeVisible();

  await page.getByRole('tab', { name: 'Draw' }).click();

  const canvas = page.getByTestId('signature-pad-draw');

  // A stationary tap should create a visible dot.
  await canvas.click({ position: { x: 60, y: 60 } });

  await expect.poll(async () => await countInkedPixels(canvas)).toBeGreaterThan(0);

  const singleDotPixels = await countInkedPixels(canvas);

  const box = await canvas.boundingBox();

  if (!box) {
    throw new Error('Signature canvas is not visible');
  }

  // A tap that drifts within the movement threshold must still leave a full-size dot.
  await page.mouse.move(box.x + 140, box.y + 60);
  await page.mouse.down();
  await page.mouse.move(box.x + 142, box.y + 60);
  await page.mouse.up();

  await expect.poll(async () => await countInkedPixels(canvas)).toBeGreaterThan(singleDotPixels * 1.5);

  const twoDotPixels = await countInkedPixels(canvas);

  // A normal freehand stroke should draw more pixels than a tap.
  await page.mouse.move(box.x + 60, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 220, box.y + 100, { steps: 16 });
  await page.mouse.up();

  await expect.poll(async () => await countInkedPixels(canvas)).toBeGreaterThan(twoDotPixels + singleDotPixels * 5);

  // Undo the freehand stroke without removing the dots.
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(async () => await countInkedPixels(canvas)).toBe(twoDotPixels);

  // Undo the second dot while keeping the first.
  await page.getByRole('button', { name: 'Undo' }).click();

  await expect.poll(async () => await countInkedPixels(canvas)).toBe(singleDotPixels);
});
