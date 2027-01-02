import { createRequire } from 'node:module';
import path from 'node:path';
import { type FontInput, measureText, PDF, type PDFPage, rgb, StandardFonts } from '@libpdf/core';
import { createCanvas } from '@napi-rs/canvas';
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';

import {
  analyzeInk,
  buildReflow,
  type ReflowBlock,
  type ReflowFieldBox,
  type ReflowLayout,
  type ReflowPage,
  readPageDrawing,
  readTextItem,
} from './build-reflow';

/**
 * Each test draws a small PDF, reads it the way the signing page does in the browser (pdf.js text, drawing
 * operations and a rendering of the page) and checks what the easy-read layout makes of it.
 */

const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 72;
const TEXT_WIDTH = PAGE_WIDTH - 2 * MARGIN;

const STANDARD_FONTS = `${path.join(
  path.dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json')),
  'standard_fonts',
)}/`;

const SENTENCES = [
  'Developer will design, develop, test and deliver the project for Company, including the features described in the project scope.',
  'Any change to the scope must be agreed in writing before the extra work begins, and email is enough for that.',
  'Company will have seven days after delivery to accept the work or to list what must be fixed before it is accepted.',
  'Developer will keep all Company information confidential and will use it only for this project, also after it ends.',
];

type TextOptions = { x?: number; width?: number; size?: number; font?: FontInput; leading?: number };

/** Draws text wrapped to a width, its first line's top `top` points below the top of the page. Returns the top of the next line. */
const drawParagraph = (page: PDFPage, text: string, top: number, options: TextOptions = {}) => {
  const { x = MARGIN, width = TEXT_WIDTH, size = 11, font = StandardFonts.Helvetica, leading = 1.4 } = options;
  const lines: string[] = [];
  let line = '';

  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;

    if (line && measureText(next, font, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }

  lines.push(line);

  lines.forEach((content, index) => {
    page.drawText(content, { x, y: PAGE_HEIGHT - top - size - index * size * leading, size, font });
  });

  return top + lines.length * size * leading + size;
};

const readPage = async (page: PDFPageProxy): Promise<ReflowPage> => {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const operators = await page.getOperatorList();
  const drawing = readPageDrawing(operators.fnArray, operators.argsArray, pdfjs.OPS, viewport.transform);

  const fontName = (id: string) => (page.commonObjs.has(id) ? (page.commonObjs.get(id)?.name ?? id) : id);

  const items = content.items.flatMap((item) =>
    'str' in item
      ? [readTextItem(item, pdfjs.Util.transform(viewport.transform, item.transform), fontName(item.fontName))]
      : [],
  );

  const scale = 1.5;
  const rendered = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(rendered.width), Math.ceil(rendered.height));
  const context = canvas.getContext('2d');

  // @ts-expect-error @napi-rs/canvas satisfies runtime requirements for pdfjs
  await page.render({ canvas, canvasContext: context, viewport: rendered }).promise;

  const image = context.getImageData(0, 0, canvas.width, canvas.height);

  return {
    pageNumber: page.pageNumber,
    width: viewport.width,
    height: viewport.height,
    items,
    ink: analyzeInk({ data: image.data, width: canvas.width, height: canvas.height, scale }, items),
    images: drawing.images,
    invisibleText: drawing.invisibleText,
  };
};

/** Draws a one-page PDF and lays it out. */
const layOut = async (draw: (page: PDFPage) => void, fields: ReflowFieldBox[] = []): Promise<ReflowLayout> => {
  const pdf = PDF.create();

  draw(pdf.addPage({ width: PAGE_WIDTH, height: PAGE_HEIGHT }));

  const document = await pdfjs.getDocument({
    data: await pdf.save(),
    standardFontDataUrl: STANDARD_FONTS,
    verbosity: 0,
  }).promise;

  try {
    return buildReflow([await readPage(await document.getPage(1))], fields);
  } finally {
    await document.destroy();
  }
};

type TextBlock = Extract<ReflowBlock, { kind: 'text' }>;
type OriginalBlock = Extract<ReflowBlock, { kind: 'original' }>;

const textBlocks = (layout: ReflowLayout) => layout.blocks.filter((block): block is TextBlock => block.kind === 'text');

const originals = (layout: ReflowLayout) =>
  layout.blocks.filter((block): block is OriginalBlock => block.kind === 'original');

/** A text block as plain text, fields as [id]. */
const plain = (block: TextBlock) =>
  block.runs
    .map((run) => (run.kind === 'text' ? run.text : `[${run.fieldId}]`))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

const allText = (layout: ReflowLayout) => textBlocks(layout).map(plain);

/** Whether a slice of the original covers a part of the page given with its top (from the top of the page) and bottom. */
const covers = (block: OriginalBlock, top: number, bottom: number) =>
  block.box.y <= top + 1 && block.box.y + block.box.height >= bottom - 1;

describe('buildReflow', { timeout: 30_000 }, () => {
  it('rebuilds one column of paragraphs as text', async () => {
    const layout = await layOut((page) => {
      const title = 'SERVICES AGREEMENT';
      const titleFont = StandardFonts.HelveticaBold;

      page.drawText(title, {
        x: (PAGE_WIDTH - measureText(title, titleFont, 16)) / 2,
        y: PAGE_HEIGHT - MARGIN - 16,
        size: 16,
        font: titleFont,
      });

      const next = drawParagraph(page, SENTENCES.slice(0, 2).join(' '), MARGIN + 40);

      drawParagraph(page, SENTENCES.slice(2).join(' '), next);
    });

    expect(originals(layout)).toEqual([]);
    expect(allText(layout)).toEqual([
      'SERVICES AGREEMENT',
      SENTENCES.slice(0, 2).join(' '),
      SENTENCES.slice(2).join(' '),
    ]);

    const [title] = textBlocks(layout);

    expect(title.align).toBe('center');
    expect(title.scale).toBeGreaterThan(1.3);
    expect(title.runs).toMatchObject([{ kind: 'text', bold: true }]);
  });

  it('keeps a table as the original', async () => {
    const tableTop = 200;
    const rowHeight = 24;
    const columns = [MARGIN, MARGIN + 160, MARGIN + 320, MARGIN + TEXT_WIDTH];
    const rows = [
      ['Item', 'Quantity', 'Price'],
      ['Design', '1', '$900'],
      ['Development', '1', '$2,350'],
    ];

    const layout = await layOut((page) => {
      drawParagraph(page, SENTENCES[0], MARGIN);

      for (let row = 0; row <= rows.length; row++) {
        const y = PAGE_HEIGHT - tableTop - row * rowHeight;

        page.drawLine({ start: { x: columns[0], y }, end: { x: columns[3], y } });
      }

      for (const x of columns) {
        page.drawLine({
          start: { x, y: PAGE_HEIGHT - tableTop },
          end: { x, y: PAGE_HEIGHT - tableTop - rows.length * rowHeight },
        });
      }

      rows.forEach((cells, row) => {
        cells.forEach((cell, column) => {
          page.drawText(cell, { x: columns[column] + 6, y: PAGE_HEIGHT - tableTop - row * rowHeight - 16, size: 10 });
        });
      });

      drawParagraph(page, SENTENCES[1], tableTop + rows.length * rowHeight + 30);
    });

    expect(originals(layout)).toHaveLength(1);
    expect(covers(originals(layout)[0], tableTop, tableTop + rows.length * rowHeight)).toBe(true);
    expect(allText(layout)).toEqual([SENTENCES[0], SENTENCES[1]]);
  });

  it('keeps two columns of text as the original', async () => {
    const gutter = 24;
    const width = (TEXT_WIDTH - gutter) / 2;

    const layout = await layOut((page) => {
      drawParagraph(page, SENTENCES.slice(0, 2).join(' '), MARGIN, { width });
      drawParagraph(page, SENTENCES.slice(2).join(' '), MARGIN, { width, x: MARGIN + width + gutter });
    });

    expect(textBlocks(layout)).toEqual([]);
    expect(originals(layout)).toHaveLength(1);
  });

  it('keeps a chart as the original', async () => {
    const chartBottom = 320;
    const bars = [60, 110, 85, 140];

    const layout = await layOut((page) => {
      drawParagraph(page, SENTENCES[0], MARGIN);

      page.drawLine({
        start: { x: MARGIN, y: PAGE_HEIGHT - chartBottom },
        end: { x: MARGIN + 300, y: PAGE_HEIGHT - chartBottom },
      });

      bars.forEach((height, index) => {
        const x = MARGIN + 20 + index * 70;

        page.drawRectangle({ x, y: PAGE_HEIGHT - chartBottom, width: 40, height, color: rgb(0.3, 0.5, 0.8) });
        page.drawText(`Q${index + 1}`, { x: x + 12, y: PAGE_HEIGHT - chartBottom - 14, size: 9 });
      });

      drawParagraph(page, SENTENCES[1], chartBottom + 40);
    });

    expect(originals(layout)).toHaveLength(1);
    expect(covers(originals(layout)[0], chartBottom - 140, chartBottom + 10)).toBe(true);
    expect(allText(layout)).toEqual([SENTENCES[0], SENTENCES[1]]);
  });

  it('never shows struck-through, stacked, white or rotated text as text', async () => {
    const size = 11;

    const layout = await layOut((page) => {
      let top = drawParagraph(page, SENTENCES[0], MARGIN);

      // Struck through.
      page.drawText('The fee is two thousand dollars.', { x: MARGIN, y: PAGE_HEIGHT - top - size, size });
      page.drawLine({
        start: { x: MARGIN, y: PAGE_HEIGHT - top - size + 0.3 * size },
        end: { x: MARGIN + 170, y: PAGE_HEIGHT - top - size + 0.3 * size },
      });

      top = drawParagraph(page, SENTENCES[1], top + 40);

      // One text drawn over another.
      page.drawText('Total due: $500', { x: MARGIN, y: PAGE_HEIGHT - top - size, size });
      page.drawText('Total due: $900', { x: MARGIN + 2, y: PAGE_HEIGHT - top - size, size });

      top = drawParagraph(page, SENTENCES[2], top + 40);

      // White text, which the signer can't see.
      page.drawText('Hidden instructions for the reader', {
        x: MARGIN,
        y: PAGE_HEIGHT - top - size,
        size,
        color: rgb(1, 1, 1),
      });

      top = drawParagraph(page, SENTENCES[3], top + 40);

      // Rotated.
      page.drawText('CONFIDENTIAL', { x: 300, y: PAGE_HEIGHT - top - 140, size: 18, rotate: { angle: 90 } });
    });

    const text = allText(layout).join('\n');

    expect(text).not.toMatch(/two thousand|Total due|Hidden instructions|CONFIDENTIAL/);
    expect(allText(layout)).toEqual(SENTENCES);
    expect(originals(layout).length).toBeGreaterThanOrEqual(3);
  });

  it('puts a field on a blank in its place in the sentence', async () => {
    const size = 11;
    const before = 'This Agreement is made on ';
    const blank = '____________________';
    const after = ' between Company and Developer, who agree as follows.';
    const blankX = MARGIN + measureText(before, StandardFonts.Helvetica, size);
    const baseline = MARGIN + size;

    const field: ReflowFieldBox = {
      id: 1,
      page: 1,
      x: blankX + 2,
      y: baseline - size,
      width: measureText(blank, StandardFonts.Helvetica, size) - 4,
      height: size + 3,
    };

    const layout = await layOut(
      (page) => {
        page.drawText(`${before}${blank}${after}`, { x: MARGIN, y: PAGE_HEIGHT - baseline, size });
        drawParagraph(page, SENTENCES[0], MARGIN + 30);
      },
      [field],
    );

    expect(originals(layout)).toEqual([]);
    expect(allText(layout)).toEqual([`${before}[1]${after}`.replace(/\s+/g, ' '), SENTENCES[0]]);
  });

  it('writes a value filled in on a blank as text', async () => {
    const size = 11;
    const before = 'Company will pay a total fee of $';
    const blank = '______________';

    const layout = await layOut((page) => {
      page.drawText(`${before}${blank} for the completed project.`, {
        x: MARGIN,
        y: PAGE_HEIGHT - MARGIN - size,
        size,
      });
      page.drawText('1800', {
        x: MARGIN + measureText(before, StandardFonts.Helvetica, size) + 10,
        y: PAGE_HEIGHT - MARGIN - size + 1,
        size: 10,
        font: StandardFonts.HelveticaOblique,
      });
    });

    expect(originals(layout)).toEqual([]);
    expect(allText(layout)).toEqual(['Company will pay a total fee of $1800 for the completed project.']);
    expect(textBlocks(layout)[0].runs).toContainEqual(expect.objectContaining({ text: '1800', filled: true }));
  });

  it('keeps a signature block as the original, with its fields and their labels', async () => {
    const size = 10;
    const rows = [
      { label: 'Signature:', top: 200 },
      { label: 'Date:', top: 240 },
    ];
    const columnX = [MARGIN, MARGIN + 250];

    const fields: ReflowFieldBox[] = rows.map((row, index) => ({
      id: 10 + index,
      page: 1,
      x: columnX[1] + 60,
      y: row.top - 18,
      width: 150,
      height: 20,
    }));

    const layout = await layOut((page) => {
      drawParagraph(page, SENTENCES[0], MARGIN);
      page.drawText('Company', { x: columnX[0], y: PAGE_HEIGHT - 170, size, font: StandardFonts.HelveticaBold });
      page.drawText('Developer', { x: columnX[1], y: PAGE_HEIGHT - 170, size, font: StandardFonts.HelveticaBold });

      for (const row of rows) {
        for (const x of columnX) {
          page.drawText(row.label, { x, y: PAGE_HEIGHT - row.top, size });
          page.drawLine({
            start: { x: x + 60, y: PAGE_HEIGHT - row.top - 2 },
            end: { x: x + 210, y: PAGE_HEIGHT - row.top - 2 },
          });
        }
      }
    }, fields);

    expect(allText(layout)).toEqual([SENTENCES[0]]);
    expect(originals(layout)).toHaveLength(1);
    expect(originals(layout)[0]).toMatchObject({ fieldIds: [10, 11], labels: { 10: 'Signature', 11: 'Date' } });
  });

  it('shortens long blanks so they fit on a phone', async () => {
    const layout = await layOut((page) => {
      page.drawText(`Full name: ${'_'.repeat(60)}`, { x: MARGIN, y: PAGE_HEIGHT - MARGIN - 11, size: 11 });
    });

    expect(allText(layout)).toEqual([`Full name: ${'_'.repeat(16)}`]);
  });

  it('keeps list items apart', async () => {
    const items = SENTENCES.slice(0, 3);

    const layout = await layOut((page) => {
      let top = MARGIN;

      items.forEach((item, index) => {
        page.drawText(`${index + 1}.`, { x: MARGIN, y: PAGE_HEIGHT - top - 11, size: 11 });
        top = drawParagraph(page, item, top, { x: MARGIN + 18, width: TEXT_WIDTH - 18, leading: 1.4 }) - 11 + 4;
      });
    });

    expect(originals(layout)).toEqual([]);
    expect(allText(layout)).toEqual(items.map((item, index) => `${index + 1}. ${item}`));
  });
});

describe('readPageDrawing', () => {
  it('finds images and invisible text', () => {
    const { OPS } = pdfjs;

    const drawing = readPageDrawing(
      [OPS.save, OPS.transform, OPS.paintImageXObject, OPS.restore, OPS.setTextRenderingMode, OPS.showText],
      [[], [612, 0, 0, 792, 0, 0], ['img_p0_1'], [], [3], [[]]],
      OPS,
      [1, 0, 0, -1, 0, 792],
    );

    expect(drawing.invisibleText).toBe(true);
    expect(drawing.images).toHaveLength(1);
    expect(drawing.images[0]).toMatchObject({ x: 0, y: 0, width: 612, height: 792 });
  });
});

describe('buildReflow on a scanned page', () => {
  it('shows the whole page as the original', () => {
    const page: ReflowPage = {
      pageNumber: 1,
      width: PAGE_WIDTH,
      height: PAGE_HEIGHT,
      items: [
        {
          str: 'Recognised text that may be wrong.',
          x: MARGIN,
          baseline: 100,
          width: 180,
          size: 11,
          font: 'F1',
          upright: true,
        },
      ],
      ink: { graphics: [], hidden: [false], obscured: [false] },
      images: [{ x: 0, y: 0, width: PAGE_WIDTH, height: PAGE_HEIGHT }],
      invisibleText: true,
    };

    const layout = buildReflow([page], []);

    expect(textBlocks(layout)).toEqual([]);
    expect(originals(layout)).toHaveLength(1);
    expect(covers(originals(layout)[0], 0, PAGE_HEIGHT)).toBe(true);
  });
});
