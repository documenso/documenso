import { prisma } from '@documenso/prisma';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import { clickSigningField, openSigningPage } from '../fixtures/envelope-signing';

test.use({ hasTouch: true });

for (const pointer of ['touch', 'pen'] as const) {
  test(`a second touch cannot interrupt a ${pointer} signature stroke`, async ({ page, request }) => {
    const { cdp, point, drawStroke, signAndCheckImage } = await openPad(page, request);

    await drawStroke(pointer, async (position) => {
      // CDP adds another finger to an existing touch sequence through touchMove.
      const held = pointer === 'touch' ? [{ id: 1, ...position }] : [];
      const second = { id: 2, ...point(0.25, 0.75) };
      const moved = { id: 2, ...point(0.4, 0.75) };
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
    });

    await signAndCheckImage();
  });
}

test('a pen can start drawing while a stationary touch rests on the pad', async ({ page, request }) => {
  const { touch, point, drawStroke, signAndCheckImage } = await openPad(page, request);
  const restingFinger = point(0.25, 0.75);

  await touch('down', restingFinger);
  await drawStroke('pen');
  await touch('up', restingFinger);

  await signAndCheckImage();
});

test('a pen cannot take over a touch stroke that has already drawn ink', async ({ page, request }) => {
  const { point, pen, drawStroke, signAndCheckImage } = await openPad(page, request);

  await drawStroke('touch', async () => {
    await pen('down', point(0.25, 0.75));
    await pen('move', point(0.4, 0.75));
    await pen('up', point(0.4, 0.75));
  });

  await signAndCheckImage();
});

test('a touch stroke continues after losing pointer capture inside the pad', async ({ page, request }) => {
  const { pad, drawStroke, signAndCheckImage } = await openPad(page, request);

  await pad.evaluate((canvas: HTMLCanvasElement) => {
    canvas.addEventListener('gotpointercapture', (event) => canvas.releasePointerCapture(event.pointerId), {
      once: true,
    });
  });
  await drawStroke('touch');

  await signAndCheckImage();
});

test('losing focus mid-stroke saves both visible strokes', async ({ page, request }) => {
  const { pad, point, signAndCheckImage } = await openPad(page, request);

  const drag = async (y: number) => {
    const start = point(0.1, y);
    const end = point(0.9, y);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 16 });
  };

  await drag(0.3);
  await page.mouse.up();
  await drag(0.7);

  // Playwright keeps background tabs focused. Focusing a child frame triggers a real window blur.
  await pad.evaluate((canvas: HTMLCanvasElement) => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;pointer-events:none;width:1px;height:1px';
    canvas.parentElement?.appendChild(frame);
    frame.contentWindow?.focus();
    frame.remove();
  });
  await page.mouse.up();

  const bothVisible = await pad.evaluate((canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    const half = canvas.height / 2;
    return [0, half].every((y) => ctx?.getImageData(0, y, canvas.width, half).data.some((value) => value > 0));
  });
  expect(bothVisible).toBe(true);
  await signAndCheckImage();
});

const openPad = async (page: Page, request: APIRequestContext) => {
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
  const point = (x: number, y = 0.4) => ({
    x: box.x + box.width * x,
    y: box.y + box.height * y,
  });

  const pen = (phase: Phase, position: Position) => {
    const type = { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' } as const;
    return cdp.send('Input.dispatchMouseEvent', {
      type: type[phase],
      pointerType: 'pen',
      button: 'left',
      buttons: phase === 'up' ? 0 : 1,
      ...position,
    });
  };

  const touch = (phase: Phase, position: Position) => {
    const type = { down: 'touchStart', move: 'touchMove', up: 'touchEnd' } as const;
    return cdp.send('Input.dispatchTouchEvent', {
      type: type[phase],
      touchPoints: phase === 'up' ? [] : [{ id: 1, ...position }],
    });
  };

  const drawStroke = async (pointer: 'touch' | 'pen', interrupt?: (position: Position) => Promise<void>) => {
    const draw = pointer === 'touch' ? touch : pen;
    await draw('down', point(0.1));
    for (let i = 3; i <= 18; i++) {
      const position = point(i / 20);
      await draw('move', position);
      if (i === 9) {
        await interrupt?.(position);
      }
    }

    // Releasing the pointer redraws the line and can hide missing live ink.
    const ink = await pad.evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas;
      const ctx = canvas.getContext('2d');

      return {
        start: ctx?.getImageData(0, 0, width / 4, height / 2).data.some((value) => value > 0),
        end: ctx?.getImageData(width * 0.75, 0, width / 4, height / 2).data.some((value) => value > 0),
        strayInk: ctx?.getImageData(0, height / 2, width, height / 2).data.some((value) => value > 0),
      };
    });
    await draw('up', point(0.9));
    expect(ink).toEqual({ start: true, end: true, strayInk: false });
  };

  const signAndCheckImage = async () => {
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
  };

  return { pad, cdp, point, pen, touch, drawStroke, signAndCheckImage };
};

type Phase = 'down' | 'move' | 'up';
type Position = { x: number; y: number };
