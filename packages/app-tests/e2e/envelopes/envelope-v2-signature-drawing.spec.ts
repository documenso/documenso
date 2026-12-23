import { prisma } from '@documenso/prisma';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import { clickSigningField, openSigningPage } from '../fixtures/envelope-signing';

test.use({ hasTouch: true });

for (const pointer of ['touch', 'pen'] as const) {
  test(`a second touch cannot interrupt a ${pointer} signature stroke`, async ({ page, request }) => {
    const { point, touch, drawStroke, signAndCheckImage } = await openPad(page, request);

    await drawStroke(pointer, async () => {
      await touch('down', point(0.25, 0.75), 2);
      await touch('move', point(0.4, 0.75), 2);
      await touch('up', point(0.4, 0.75), 2);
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

test('a new primary touch recovers if a previous touch never received pointerup', async ({ page, request }) => {
  const { pad, point, touch, hasInkIn, signAndCheckImage } = await openPad(page, request);
  const firstStart = point(0.1, 0.75);
  const firstEnd = point(0.5, 0.75);

  // Simulate iOS Safari dropping pointerup/pointercancel after an active touch draws ink.
  await pad.evaluate(
    (canvas: HTMLCanvasElement, { first, second }) => {
      canvas.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 99,
          pointerType: 'touch',
          isPrimary: true,
          button: 0,
          buttons: 1,
          clientX: first.x,
          clientY: first.y,
        }),
      );
      canvas.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 99,
          pointerType: 'touch',
          isPrimary: true,
          buttons: 1,
          clientX: second.x,
          clientY: second.y,
        }),
      );
    },
    { first: firstStart, second: firstEnd },
  );

  await touch('down', point(0.1, 0.3));
  for (let i = 3; i <= 18; i++) {
    await touch('move', point(i / 20, 0.3));
  }
  await touch('up', point(0.9, 0.3));

  const ink = await hasInkIn({
    priorStroke: [0, 0.5, 1, 0.5],
    newStroke: [0, 0, 1, 0.5],
  });
  expect(ink).toEqual({ priorStroke: true, newStroke: true });
  await signAndCheckImage();
});

test('losing focus mid-stroke saves both visible strokes', async ({ page, request }) => {
  const { pad, point, hasInkIn, signAndCheckImage } = await openPad(page, request);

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

  // Verify blur itself finished the stroke before releasing the mouse over the canvas.
  await expect(page.getByRole('button', { name: 'Clear Signature' })).toHaveCSS('pointer-events', 'auto');
  await page.mouse.up();

  const ink = await hasInkIn({
    first: [0, 0, 1, 0.5],
    second: [0, 0.5, 1, 0.5],
  });
  expect(ink).toEqual({ first: true, second: true });
  await signAndCheckImage();
});

test('a colour picked after drawing is applied to the saved signature', async ({ page, request }) => {
  const { pad, drawStroke, signAndCheckImage } = await openPad(page, request);

  await drawStroke('touch');
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Red' }).click();

  const getOpaqueInkColours = () => {
    return pad.evaluate((canvas: HTMLCanvasElement) => {
      const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      const colours = new Set<string>();

      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] === 255) {
          colours.add(`${pixels[i]},${pixels[i + 1]},${pixels[i + 2]}`);
        }
      }

      return [...colours];
    });
  };

  await expect.poll(getOpaqueInkColours).toEqual(['255,0,0']);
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
  const activeTouches = new Map<number, Position>();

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

  const touch = (phase: Phase, position: Position, id = 1) => {
    if (phase === 'up') {
      activeTouches.delete(id);
      return cdp.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: activeTouches.size > 0 ? [{ id, ...position }] : [],
      });
    }

    // CDP adds another finger to an existing touch sequence through touchMove.
    const type = phase === 'down' && activeTouches.size === 0 ? 'touchStart' : 'touchMove';
    activeTouches.set(id, position);

    return cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [...activeTouches.entries()].map(([touchId, pos]) => ({ id: touchId, ...pos })),
    });
  };

  const hasInkIn = <T extends string>(regions: Record<T, [number, number, number, number]>) => {
    return pad.evaluate((canvas: HTMLCanvasElement, rects: Record<string, [number, number, number, number]>) => {
      const { width, height } = canvas;
      const ctx = canvas.getContext('2d');

      return Object.fromEntries(
        Object.entries(rects).map(([name, [x, y, w, h]]) => [
          name,
          ctx?.getImageData(width * x, height * y, width * w, height * h).data.some((value) => value > 0) ?? false,
        ]),
      );
    }, regions);
  };

  const drawStroke = async (pointer: 'touch' | 'pen', interrupt?: () => Promise<void>) => {
    const draw = pointer === 'touch' ? touch : pen;
    await draw('down', point(0.1));
    for (let i = 3; i <= 18; i++) {
      await draw('move', point(i / 20));
      if (i === 9) {
        await interrupt?.();
      }
    }

    // Releasing the pointer redraws the line and can hide missing live ink.
    const ink = await hasInkIn({
      start: [0, 0, 0.25, 0.5],
      end: [0.75, 0, 0.25, 0.5],
      strayInk: [0, 0.5, 1, 0.5],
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

  return { pad, point, pen, touch, hasInkIn, drawStroke, signAndCheckImage };
};

type Phase = 'down' | 'move' | 'up';
type Position = { x: number; y: number };
