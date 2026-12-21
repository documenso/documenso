import { prisma } from '@documenso/prisma';
import { expect, test } from '@playwright/test';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import { clickSigningField, openSigningPage } from '../fixtures/envelope-signing';

test.use({ hasTouch: true });

for (const pointer of ['touch', 'pen'] as const) {
  test(`a second touch cannot interrupt a ${pointer} signature stroke`, async ({ page, request }) => {
    const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
      distributeMeta: { distributionMethod: 'NONE' },
    });
    const field = envelope.fields[0];
    const canvas = await openSigningPage(page, `/sign/${distributeResult.recipients[0].token}`);
    await clickSigningField(canvas, field);

    const pad = page.getByTestId('signature-pad-draw');
    await pad.click({ trial: true });
    const box = await pad.boundingBox();

    if (!box) {
      throw new Error('Signature pad is not visible');
    }

    const cdp = await page.context().newCDPSession(page);
    const point = (fraction: number) => ({
      x: box.x + box.width * fraction,
      y: box.y + box.height * 0.4,
    });

    const draw = async (phase: 'down' | 'move' | 'up', fraction: number) => {
      if (pointer === 'touch') {
        const type = { down: 'touchStart', move: 'touchMove', up: 'touchEnd' } as const;
        await cdp.send('Input.dispatchTouchEvent', {
          type: type[phase],
          touchPoints: phase === 'up' ? [] : [{ id: 1, ...point(fraction) }],
        });
        return;
      }

      const type = { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' } as const;
      await cdp.send('Input.dispatchMouseEvent', {
        type: type[phase],
        pointerType: 'pen',
        button: 'left',
        buttons: phase === 'up' ? 0 : 1,
        ...point(fraction),
      });
    };

    await draw('down', 0.1);
    for (let i = 3; i <= 9; i++) {
      await draw('move', i / 20);
    }

    // CDP adds another finger to an existing touch sequence through touchMove.
    const second = { id: 2, x: box.x + box.width * 0.25, y: box.y + box.height * 0.75 };
    const moved = { ...second, x: box.x + box.width * 0.4 };
    const held = pointer === 'touch' ? [{ id: 1, ...point(0.45) }] : [];
    await cdp.send('Input.dispatchTouchEvent', {
      type: pointer === 'touch' ? 'touchMove' : 'touchStart',
      touchPoints: [...held, second],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [...held, moved],
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: pointer === 'touch' ? [moved] : [],
    });

    for (let i = 10; i <= 18; i++) {
      await draw('move', i / 20);
    }

    // Releasing the pointer redraws the line and can hide missing live ink.
    const ink = await pad.evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas;
      const ctx = canvas.getContext('2d');

      return {
        start: ctx?.getImageData(0, 0, width / 4, height / 2).data.some((value) => value > 0),
        end: ctx?.getImageData(width * 0.75, 0, width / 4, height / 2).data.some((value) => value > 0),
        secondTouch: ctx?.getImageData(0, height / 2, width, height / 2).data.some((value) => value > 0),
      };
    });
    await draw('up', 0.9);
    expect(ink).toEqual({ start: true, end: true, secondTouch: false });

    const signature = await pad.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
    await page.getByRole('button', { name: 'Sign', exact: true }).click();
    await expect(async () => {
      const saved = await prisma.signature.findUniqueOrThrow({
        where: {
          fieldId: field.id,
        },
      });
      expect(saved.signatureImageAsBase64).toBe(signature);
    }).toPass({ timeout: 10_000 });
  });
}
