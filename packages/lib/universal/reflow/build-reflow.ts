/**
 * Easy-read layout of a PDF for signing on phones.
 *
 * Text that is plainly one column of paragraphs is rebuilt as paragraphs that wrap to the screen, with the
 * fields in place. Everything else (tables, columns, charts, images, boxes, form grids, text drawn over other
 * text, rotated or struck-through text) is kept as a slice of the original page, so nothing the layout cannot
 * read with certainty is ever rearranged. The PDF stays the document that is signed and sealed.
 *
 * Pure: the caller passes each page's text items (from pdf.js), what `analyzeInk` found in a rendering of the
 * page, and the fields, all in PDF points with the origin at the top left of the page.
 */

export type ReflowBox = { x: number; y: number; width: number; height: number };

export type ReflowTextItem = {
  str: string;
  /** Left edge of the text. */
  x: number;
  /** Baseline, from the top of the page. */
  baseline: number;
  width: number;
  /** Font size. */
  size: number;
  /** Font name, e.g. "AAAAAA+Arial-BoldMT" (bold and italic are read from it). */
  font: string;
  /** False for rotated, vertical, mirrored or right-to-left text, which is only ever shown as the original. */
  upright: boolean;
  /** Where text that is not upright sits on the page. */
  bounds?: ReflowBox;
};

export type ReflowGraphic = ReflowBox & {
  /** Only the outline of a rectangle is drawn (a frame or a box around text). */
  outline: boolean;
};

export type PageInk = {
  /** What is drawn besides upright text: lines, boxes, images, charts, rotated text. */
  graphics: ReflowGraphic[];
  /** Per text item: none of it is visible (white text, covered or clipped). */
  hidden: boolean[];
  /** Per text item: a line is drawn through it, it is highlighted, or part of it is covered. */
  obscured: boolean[];
};

export type ReflowPage = {
  pageNumber: number;
  width: number;
  height: number;
  items: ReflowTextItem[];
  ink: PageInk;
  /** Where images are drawn (from the page's drawing operations). */
  images: ReflowBox[];
  /** The page draws invisible text, as scanned pages with recognised (OCR) text do. */
  invisibleText: boolean;
};

export type ReflowFieldBox = {
  id: number;
  page: number;
  /** Top left corner, width and height. */
  x: number;
  y: number;
  width: number;
  height: number;
};

export type ReflowRun =
  /** `filled`: text written on a blank of the page ("______"), e.g. a value someone filled in. */
  { kind: 'text'; text: string; bold: boolean; italic: boolean; filled: boolean } | { kind: 'field'; fieldId: number };

export type ReflowBlock =
  | {
      kind: 'text';
      page: number;
      runs: ReflowRun[];
      /** Font size relative to the document's body text (1 = body). */
      scale: number;
      align: 'left' | 'center';
      indent: boolean;
    }
  | {
      /** A part of the page shown as it is. */
      kind: 'original';
      page: number;
      box: ReflowBox;
      /** Fields inside the box, top to bottom. */
      fieldIds: number[];
      /** The words in front of a field on its line ("Signature", "Date"), where there are some. */
      labels: Record<number, string>;
    }
  | { kind: 'rule'; page: number };

export type ReflowLayout = {
  blocks: ReflowBlock[];
  /** Font size of the document's body text, in points. */
  bodySize: number;
};

/* ------------------------------------------------------------------------------------------------------------ */
/* Ink: what a rendering of the page shows besides the text items.                                              */
/* ------------------------------------------------------------------------------------------------------------ */

export type PageImage = {
  /** RGBA pixels of the page rendered on white. */
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Pixels per PDF point. */
  scale: number;
};

/** A pixel whose darkest channel is below this is drawn ink (pale chart colours included, faint tints not). */
const GRAPHIC_INK = 200;
/** A text item with any pixel darker than this is visible. */
const VISIBLE_INK = 245;
/** Graphics are found on a grid of cells this many pixels wide. */
const CELL = 2;

const inkRuns = (isInk: (x: number) => boolean, from: number, to: number) => {
  let longest = 0;
  let start = from;
  let current = 0;
  let bestStart = from;

  for (let x = from; x < to; x++) {
    if (isInk(x)) {
      if (current === 0) {
        start = x;
      }

      current++;

      if (current > longest) {
        longest = current;
        bestStart = start;
      }
    } else {
      current = 0;
    }
  }

  return { longest, start: bestStart };
};

/**
 * Finds the graphics of a page (everything drawn outside the text items), the text items that are not visible,
 * and the text items that are struck through, highlighted or partly covered up.
 */
export const analyzeInk = (image: PageImage, items: ReflowTextItem[]): PageInk => {
  const { data, width, height, scale } = image;

  const darkness = (px: number, py: number) => {
    const offset = (py * width + px) * 4;

    return data[offset + 3] < 128 ? 255 : Math.min(data[offset], data[offset + 1], data[offset + 2]);
  };

  const toX = (value: number) => Math.max(0, Math.min(width, Math.round(value * scale)));
  const toY = (value: number) => Math.max(0, Math.min(height, Math.round(value * scale)));

  const textMask = new Uint8Array(width * height);
  const hidden: boolean[] = [];
  const obscured: boolean[] = [];

  for (const item of items) {
    const size = item.size;

    if (!item.upright || !item.str.trim() || item.width <= 0) {
      hidden.push(false);
      obscured.push(false);
      continue;
    }

    // Glyphs reach from the ascender (accents included) to the descender, and a little to the sides (italics).
    const maskX0 = toX(item.x - 0.12 * size);
    const maskX1 = toX(item.x + item.width + 0.12 * size);

    for (let y = toY(item.baseline - 1.08 * size); y < toY(item.baseline + 0.36 * size); y++) {
      textMask.fill(1, y * width + maskX0, y * width + maskX1);
    }

    const x0 = toX(item.x);
    const x1 = toX(item.x + item.width);

    let visible = false;

    for (let y = toY(item.baseline - 0.8 * size); y < toY(item.baseline + 0.3 * size) && !visible; y++) {
      for (let x = x0; x < x1; x++) {
        if (darkness(x, y) < VISIBLE_INK) {
          visible = true;
          break;
        }
      }
    }

    hidden.push(!visible);

    // A strikethrough, or a highlight behind the text, is ink running unbroken across words at mid height.
    let isObscured = false;

    if (visible) {
      for (let y = toY(item.baseline - 0.45 * size); y < toY(item.baseline - 0.15 * size) && !isObscured; y++) {
        isObscured = inkRuns((x) => darkness(x, y) < GRAPHIC_INK, x0, x1).longest >= 1.3 * size * scale;
      }
    }

    // Part of the text covered up (a white box over it) leaves a stretch with no ink wider than its spaces.
    if (visible && !isObscured) {
      const y0 = toY(item.baseline - 0.8 * size);
      const y1 = toY(item.baseline + 0.3 * size);
      const inkedColumn = (x: number) => {
        for (let y = y0; y < y1; y++) {
          if (darkness(x, y) < VISIBLE_INK) {
            return true;
          }
        }

        return false;
      };

      const trimmed = item.str.replace(/\s+$/, '');
      const textEnd = x0 + Math.round(((x1 - x0) * trimmed.length) / Math.max(1, item.str.length));
      const widestSpace = Math.max(1, ...(trimmed.match(/\s+/g) ?? []).map((spaces) => spaces.length));
      let empty = 0;

      for (let x = x0; x < textEnd && !isObscured; x++) {
        empty = inkedColumn(x) ? 0 : empty + 1;

        if (empty >= (0.35 * widestSpace + 1) * size * scale) {
          isObscured = true;
        }
      }
    }

    obscured.push(isObscured);
  }

  const gridWidth = Math.ceil(width / CELL);
  const gridHeight = Math.ceil(height / CELL);
  const cells = new Uint8Array(gridWidth * gridHeight);

  for (let y = 0; y < height; y++) {
    const row = y * width;
    const cellRow = ((y / CELL) | 0) * gridWidth;

    for (let x = 0; x < width; x++) {
      if (!textMask[row + x] && darkness(x, y) < GRAPHIC_INK) {
        cells[cellRow + ((x / CELL) | 0)] = 1;
      }
    }
  }

  const graphics: ReflowGraphic[] = [];
  const seen = new Uint8Array(cells.length);
  const stack: number[] = [];
  const component: number[] = [];

  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || seen[start]) {
      continue;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    component.length = 0;
    stack.push(start);
    seen[start] = 1;

    for (let cell = stack.pop(); cell !== undefined; cell = stack.pop()) {
      const cx = cell % gridWidth;
      const cy = (cell / gridWidth) | 0;

      component.push(cell);
      minX = Math.min(minX, cx);
      maxX = Math.max(maxX, cx);
      minY = Math.min(minY, cy);
      maxY = Math.max(maxY, cy);

      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;

          if (nx < 0 || ny < 0 || nx >= gridWidth || ny >= gridHeight) {
            continue;
          }

          const next = ny * gridWidth + nx;

          if (cells[next] && !seen[next]) {
            seen[next] = 1;
            stack.push(next);
          }
        }
      }
    }

    const box = {
      x: (minX * CELL) / scale,
      y: (minY * CELL) / scale,
      width: ((maxX + 1 - minX) * CELL) / scale,
      height: ((maxY + 1 - minY) * CELL) / scale,
    };

    // Specks: anti-aliasing of glyphs that reach past their box.
    if (box.width < 2 && box.height < 2) {
      continue;
    }

    // An outline: every cell lies along an edge of the bounding box.
    const edgeX = Math.max(2, (maxX - minX) * 0.03);
    const edgeY = Math.max(2, (maxY - minY) * 0.03);
    const outline =
      maxX - minX > 8 &&
      maxY - minY > 8 &&
      component.every((cell) => {
        const cx = cell % gridWidth;
        const cy = (cell / gridWidth) | 0;

        return cx - minX <= edgeX || maxX - cx <= edgeX || cy - minY <= edgeY || maxY - cy <= edgeY;
      });

    graphics.push({ ...box, outline });
  }

  return { graphics, hidden, obscured };
};

type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * Reads a page's drawing operations (pdf.js `getOperatorList`, with pdf.js's `OPS` codes and the page's
 * viewport transform at scale 1) for where images are drawn and whether any text is drawn invisibly.
 */
export const readPageDrawing = (
  fnArray: number[],
  argsArray: unknown[],
  ops: Record<string, number>,
  viewportTransform: number[],
): { images: ReflowBox[]; invisibleText: boolean } => {
  const images: ReflowBox[] = [];
  const stack: { ctm: Matrix; textMode: number }[] = [];
  const viewport = viewportTransform as Matrix;

  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let textMode = 0;
  let invisibleText = false;

  const addImage = (matrix: Matrix) => {
    const m = multiply(viewport, matrix);
    const xs = [m[4], m[0] + m[4], m[2] + m[4], m[0] + m[2] + m[4]];
    const ys = [m[5], m[1] + m[5], m[3] + m[5], m[1] + m[3] + m[5]];

    images.push({
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    });
  };

  const showsText = [ops.showText, ops.showSpacedText, ops.nextLineShowText, ops.nextLineSetSpacingShowText];
  const paintsImage = [ops.paintImageXObject, ops.paintInlineImageXObject, ops.paintImageMaskXObject];

  fnArray.forEach((fn, index) => {
    const args = (argsArray[index] ?? []) as unknown[];

    if (fn === ops.save || fn === ops.beginGroup) {
      stack.push({ ctm, textMode });
    } else if (fn === ops.restore || fn === ops.endGroup || fn === ops.paintFormXObjectEnd) {
      const state = stack.pop();

      if (state) {
        ctm = state.ctm;
        textMode = state.textMode;
      }
    } else if (fn === ops.paintFormXObjectBegin) {
      stack.push({ ctm, textMode });

      if (Array.isArray(args[0]) && args[0].length === 6) {
        ctm = multiply(ctm, args[0] as Matrix);
      }
    } else if (fn === ops.transform) {
      ctm = multiply(ctm, args as Matrix);
    } else if (fn === ops.setTextRenderingMode) {
      textMode = Number(args[0]);
    } else if (showsText.includes(fn)) {
      // 3 draws nothing, 7 only clips.
      if (textMode === 3 || textMode === 7) {
        invisibleText = true;
      }
    } else if (paintsImage.includes(fn)) {
      addImage(ctm);
    } else if (fn === ops.paintImageXObjectRepeat) {
      const [, scaleX, scaleY, positions] = args as [unknown, number, number, number[]];

      for (let i = 0; i + 1 < (positions?.length ?? 0); i += 2) {
        addImage(multiply(ctm, [scaleX, 0, 0, scaleY, positions[i], positions[i + 1]]));
      }
    } else if (fn === ops.paintImageMaskXObjectRepeat) {
      const [, scaleX, skewX, skewY, scaleY, positions] = args as [unknown, number, number, number, number, number[]];

      for (let i = 0; i + 1 < (positions?.length ?? 0); i += 2) {
        addImage(multiply(ctm, [scaleX, skewX ?? 0, skewY ?? 0, scaleY, positions[i], positions[i + 1]]));
      }
    }
  });

  return { images, invisibleText };
};

/**
 * A pdf.js text item (`getTextContent`) as the layout reads it. `transform` is the item's transform multiplied
 * by the page's viewport transform at scale 1 (pdf.js `Util.transform`), so the origin is the top left.
 */
export const readTextItem = (
  item: { str: string; width: number; dir: string },
  transform: number[],
  font: string,
): ReflowTextItem => {
  const [a, b, c, d, x, baseline] = transform;

  // Upright text runs left to right along the page; a slant (a made-up italic) still counts.
  const upright = item.dir !== 'rtl' && a > 0 && d < 0 && Math.abs(b) <= 0.02 * a && Math.abs(c) <= 0.6 * Math.abs(d);
  const size = upright ? Math.abs(d) : Math.hypot(c, d);

  if (upright) {
    return { str: item.str, x, baseline, width: item.width, size, font, upright };
  }

  // The box the text covers, from a little below its baseline to the top of its letters.
  const along = Math.hypot(a, b) || 1;
  const up = Math.hypot(c, d) || 1;
  const [ux, uy] = [(a / along) * item.width, (b / along) * item.width];
  const [vx, vy] = [(c / up) * size, (d / up) * size];
  const xs = [x - 0.3 * vx, x + ux - 0.3 * vx, x + vx, x + ux + vx];
  const ys = [baseline - 0.3 * vy, baseline + uy - 0.3 * vy, baseline + vy, baseline + uy + vy];

  return {
    str: item.str,
    x,
    baseline,
    width: item.width,
    size,
    font,
    upright,
    bounds: {
      x: Math.min(...xs),
      y: Math.min(...ys),
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    },
  };
};

/* ------------------------------------------------------------------------------------------------------------ */
/* Layout.                                                                                                    */
/* ------------------------------------------------------------------------------------------------------------ */

/** Text smaller than this (e.g. 2 pt field placeholders) is not part of what the signer reads. */
const MIN_VISIBLE_SIZE = 3;
const PLACEHOLDER = /\{\{[^}]*\}\}/g;
// Control characters, the replacement character and private-use code points.
// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what a PDF without a text mapping gives
const UNREADABLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffd\ue000-\uf8ff]/;
const SENTENCE_END = /[.:;!?]["'”’)]*$/;
const LIST_MARKER = /^(?:\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\(?[ivxIVX]{1,4}[.)]|[•●○◦▪■□‣·–—*-])\s+/;
/** A list marker set as a text item of its own: "1", "1.", "(a)", "•". */
const MARKER = /^(?:\(?\d{1,3}[.)]?|\(?[a-zA-Z][.)]|\(?[ivxIVX]{1,4}[.)]|[•●○◦▪■□‣·–—*-])$/;
/** A gap wider than this many font sizes splits a line: columns, table cells, form rows. */
const COLUMN_GAP = 1.5;

const isBold = (font: string) => /bold|black|heavy|semibold|demi/i.test(font);
const isItalic = (font: string) => /italic|oblique/i.test(font);

// Widths of the printable ASCII characters in Helvetica, per 1000 units of font size, to estimate where a
// blank ("____") sits inside a text item. Only the proportions matter: they are scaled to the item's width.
const ASCII_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
];
const OTHER_WIDTHS: Record<string, number> = {
  '‘': 222,
  '’': 222,
  '“': 333,
  '”': 333,
  '–': 556,
  '—': 1000,
  '•': 350,
  '…': 1000,
  ' ': 278,
};

const charWidth = (char: string) => {
  const code = char.charCodeAt(0);

  return code >= 32 && code <= 126 ? ASCII_WIDTHS[code - 32] : (OTHER_WIDTHS[char] ?? 556);
};

const mostCommon = (values: number[]) => {
  const counts = new Map<number, number>();
  let best = values[0] ?? 0;

  for (const value of values) {
    const key = Math.round(value * 2) / 2;
    const count = (counts.get(key) ?? 0) + 1;

    counts.set(key, count);

    if (count > (counts.get(best) ?? 0)) {
      best = key;
    }
  }

  return best;
};

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0);

type Item = {
  str: string;
  x: number;
  right: number;
  baseline: number;
  size: number;
  bold: boolean;
  italic: boolean;
  obscured: boolean;
};

/** A part of a text item: plain text, or a blank ("____") that a value or a field may take. */
type Part = {
  text: string;
  x: number;
  right: number;
  blank: boolean;
  fill?: Item;
  fieldId?: number;
};

type Piece =
  | {
      kind: 'text';
      text: string;
      x: number;
      right: number;
      size: number;
      bold: boolean;
      italic: boolean;
      filled: boolean;
    }
  /** `inBlank`: the field took the place of a blank in the text. */
  | { kind: 'field'; fieldId: number; x: number; right: number; inBlank: boolean };

type Line = {
  page: number;
  baseline: number;
  /** Most common font size. */
  size: number;
  maxSize: number;
  left: number;
  right: number;
  items: Item[];
  fields: ReflowFieldBox[];
  pieces: Piece[];
  /** Not one plain run of text: shown as the original. */
  complex: boolean;
};

const splitAtBlanks = (item: Item): Part[] => {
  const chars = [...item.str];

  if (!/_{3,}/.test(item.str)) {
    return [{ text: item.str, x: item.x, right: item.right, blank: false }];
  }

  const widths = chars.map(charWidth);
  const total = widths.reduce((sum, w) => sum + w, 0) || 1;
  const positions = [item.x];

  for (const w of widths) {
    positions.push(positions[positions.length - 1] + ((item.right - item.x) * w) / total);
  }

  const parts: Part[] = [];
  let start = 0;

  while (start < chars.length) {
    let end = start;
    const blank = chars[start] === '_';

    while (end < chars.length && (chars[end] === '_') === blank) {
      end++;
    }

    // A run of fewer than three underscores is ordinary text.
    const isBlank = blank && end - start >= 3;
    const text = chars.slice(start, end).join('');
    const last = parts[parts.length - 1];

    if (!isBlank && last && !last.blank) {
      last.text += text;
      last.right = positions[end];
    } else {
      parts.push({ text, x: positions[start], right: positions[end], blank: isBlank });
    }

    start = end;
  }

  return parts;
};

/** The one free blank that a value or field spanning x0..x1 sits on, if there is exactly one. */
const blankUnder = (parts: Part[], x0: number, x1: number, size: number, mustFit: boolean) => {
  const center = (x0 + x1) / 2;

  const hits = parts.filter((part) => {
    if (!part.blank || part.fill || part.fieldId !== undefined) {
      return false;
    }

    const tolerance = Math.max(0.8 * size, 0.15 * (part.right - part.x));

    return (
      center >= part.x - tolerance &&
      center <= part.right + tolerance &&
      (!mustFit || (x0 >= part.x - 2 * tolerance && x1 <= part.right + 2 * tolerance))
    );
  });

  return hits.length === 1 ? hits[0] : null;
};

const textOf = (pieces: Piece[]) =>
  pieces
    .flatMap((piece) => (piece.kind === 'text' ? [piece.text] : []))
    .join(' ')
    .trim();

/**
 * Works out a line's pieces left to right: values written on blanks and fields on blanks take the blank's
 * place. Marks the line complex when it is not one plain run of text.
 */
const analyseLine = (line: Line) => {
  const items = [...line.items].sort((a, b) => a.x - b.x);
  const parts = new Map(items.map((item) => [item, splitAtBlanks(item)]));
  const partsOf = (item: Item) => parts.get(item) ?? [];
  const fillers = new Set<Item>();

  let complex = items.some((item) => item.obscured);

  // Text drawn over other text: a value written on a blank goes into the blank, anything else is stacked text.
  const fillBlank = (carrier: Item, filler: Item) => {
    if (fillers.has(filler) || fillers.has(carrier) || /_{3,}/.test(filler.str)) {
      return false;
    }

    const blank = blankUnder(partsOf(carrier), filler.x, filler.right, carrier.size, true);

    if (!blank) {
      return false;
    }

    blank.fill = filler;
    fillers.add(filler);

    return true;
  };

  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i];
      const b = items[j];

      if (overlap(a.x, a.right, b.x, b.right) <= Math.max(1, 0.15 * Math.min(a.size, b.size))) {
        continue;
      }

      if (!fillBlank(a, b) && !fillBlank(b, a)) {
        complex = true;
      }
    }
  }

  const loose: ReflowFieldBox[] = [];

  for (const field of line.fields) {
    const candidates = items
      .filter((item) => !fillers.has(item))
      .flatMap((item) => {
        const blank = blankUnder(partsOf(item), field.x, field.x + field.width, item.size, false);

        return blank ? [blank] : [];
      });

    if (candidates.length === 1) {
      candidates[0].fieldId = field.id;
      continue;
    }

    // A field drawn over words hides them on the page.
    const coversText = items.some(
      (item) =>
        !fillers.has(item) &&
        partsOf(item).some(
          (part) =>
            (!part.blank || part.fill) && overlap(part.x, part.right, field.x, field.x + field.width) > 0.5 * line.size,
        ),
    );

    if (coversText || candidates.length > 1) {
      complex = true;
    }

    loose.push(field);
  }

  const pieces: Piece[] = [];

  for (const item of items) {
    if (fillers.has(item)) {
      continue;
    }

    for (const part of partsOf(item)) {
      if (part.fieldId !== undefined) {
        pieces.push({ kind: 'field', fieldId: part.fieldId, x: part.x, right: part.right, inBlank: true });
      } else if (part.fill) {
        pieces.push({
          kind: 'text',
          text: part.fill.str.trim(),
          x: part.x,
          right: part.right,
          size: part.fill.size,
          bold: part.fill.bold,
          italic: part.fill.italic,
          filled: true,
        });
      } else {
        pieces.push({
          kind: 'text',
          text: part.text,
          x: part.x,
          right: part.right,
          size: item.size,
          bold: item.bold,
          italic: item.italic,
          filled: false,
        });
      }
    }
  }

  for (const field of loose) {
    pieces.push({ kind: 'field', fieldId: field.id, x: field.x, right: field.x + field.width, inBlank: false });
  }

  const center = (piece: Piece) => (piece.x + piece.right) / 2;

  pieces.sort((a, b) => center(a) - center(b));

  // Columns, table cells and form rows leave wide gaps between the words of a line. Justified text can too,
  // but spreads single words evenly. A field on a blank stands in for words.
  const words = pieces.filter((piece) => piece.kind === 'text' || piece.inBlank);
  const gaps = words.slice(1).map((word, i) => word.x - words[i].right);

  if (gaps.some((gap) => gap > COLUMN_GAP * line.size)) {
    const widest = Math.max(...gaps);
    const justified =
      words.length >= 3 &&
      words.every((word) => word.kind === 'text' && !/\S\s+\S/.test(word.text.trim())) &&
      widest <= 3 * line.size &&
      widest - Math.min(...gaps) <= 0.25 * widest;

    if (!justified) {
      complex = true;
    }
  }

  // The line's size is that of most of its words; a value written on a blank may be set smaller.
  const weighted = words.flatMap((piece) =>
    piece.kind !== 'text' || piece.filled
      ? []
      : new Array<number>(Math.min(40, Math.max(1, piece.text.trim().length))).fill(piece.size),
  );

  if (weighted.length > 0) {
    line.size = mostCommon(weighted);
  }

  line.pieces = pieces;
  line.complex = complex;
};

const measureLine = (line: Line) => {
  const sizes = line.items.map((item) => item.size);

  line.size = mostCommon(sizes);
  line.maxSize = Math.max(...sizes);
  line.left = Math.min(...line.items.map((item) => item.x));
  line.right = Math.max(...line.items.map((item) => item.right));
};

/** Where a line's glyphs are (for slices of the original). */
const lineBox = (line: Line) => ({
  top: line.baseline - 1.0 * line.maxSize,
  bottom: line.baseline + 0.3 * line.maxSize,
});

/** A narrower band (x-height to just below the baseline) used to tell lines that sit side by side. */
const lineBand = (line: Line) => ({
  top: line.baseline - 0.72 * line.maxSize,
  bottom: line.baseline + 0.12 * line.maxSize,
});

type Element =
  | { kind: 'line'; line: Line; top: number; bottom: number }
  | { kind: 'graphic'; graphic: ReflowGraphic; rule: boolean; top: number; bottom: number }
  | { kind: 'field'; field: ReflowFieldBox; top: number; bottom: number };

type Cluster = {
  kind: 'text' | 'field' | 'rule' | 'original';
  elements: Element[];
  top: number;
  bottom: number;
};

type PageLayout = {
  page: ReflowPage;
  clusters: Cluster[];
  column: { left: number; right: number } | null;
  sizes: number[];
};

const isRule = (graphic: ReflowBox) => graphic.height <= 2.2 && graphic.width >= 8;

const layoutPage = (page: ReflowPage, fields: ReflowFieldBox[]): PageLayout => {
  const pageArea = page.width * page.height;
  const areaOnPage = (box: ReflowBox) =>
    Math.max(0, Math.min(box.x + box.width, page.width) - Math.max(box.x, 0)) *
    Math.max(0, Math.min(box.y + box.height, page.height) - Math.max(box.y, 0));

  // A scanned page is a picture of the document; its invisible text is machine-read and may be wrong.
  const scanned = page.invisibleText && page.images.reduce((sum, box) => sum + areaOnPage(box), 0) >= 0.5 * pageArea;

  // Pale parts of a picture may not show as ink, but the whole picture belongs together. A picture filling
  // most of the page is a background (letterhead paper), drawn behind the text.
  const graphics: ReflowGraphic[] = scanned
    ? [{ x: 0, y: 0, width: page.width, height: page.height, outline: false }]
    : [
        ...page.ink.graphics,
        ...page.images.filter((box) => areaOnPage(box) < 0.5 * pageArea).map((box) => ({ ...box, outline: false })),
      ];
  const items: Item[] = [];

  page.items.forEach((raw, index) => {
    if (scanned || page.ink.hidden[index]) {
      return;
    }

    let str = raw.str.replace(PLACEHOLDER, '');

    if (!str.trim()) {
      return;
    }

    // Symbol fonts draw bullets with letters ("l" is a dot in ZapfDingbats).
    if (/dingbat|wingding/i.test(raw.font) && str.trim().length === 1) {
      str = '•';
    }

    if (!raw.upright) {
      graphics.push({
        ...(raw.bounds ?? { x: raw.x, y: raw.baseline - raw.size, width: raw.width, height: raw.size }),
        outline: false,
      });
      return;
    }

    if (raw.size < MIN_VISIBLE_SIZE) {
      return;
    }

    const item: Item = {
      str,
      x: raw.x,
      right: raw.x + raw.width,
      baseline: raw.baseline,
      size: raw.size,
      bold: isBold(raw.font),
      italic: isItalic(raw.font),
      // Characters the PDF gives no meaning for (its text does not say what is drawn) can only be shown as drawn.
      obscured: !!page.ink.obscured[index] || UNREADABLE.test(str),
    };

    // Text drawn twice, slightly offset, is a way of making it look bold.
    const twin = items.find(
      (other) =>
        other.str === item.str && Math.abs(other.x - item.x) < 1.5 && Math.abs(other.baseline - item.baseline) < 1.5,
    );

    if (twin) {
      twin.bold = true;
      return;
    }

    items.push(item);
  });

  items.sort((a, b) => a.baseline - b.baseline || a.x - b.x);

  // Lines: items on (nearly) the same baseline, wherever they are across the page.
  let lines: Line[] = [];

  for (const item of items) {
    const line = lines.find(
      (l) => Math.abs(l.baseline - item.baseline) <= Math.max(1.5, 0.25 * Math.min(l.size, item.size)),
    );

    if (line) {
      line.items.push(item);
    } else {
      lines.push({
        page: page.pageNumber,
        baseline: item.baseline,
        size: item.size,
        maxSize: item.size,
        left: item.x,
        right: item.right,
        items: [item],
        fields: [],
        pieces: [],
        complex: false,
      });
    }
  }

  lines.forEach(measureLine);

  // Superscripts and subscripts (footnote marks, ordinals) belong to the line they touch.
  for (const small of [...lines]) {
    const host = lines.find(
      (l) =>
        l !== small &&
        small.maxSize <= 0.8 * l.size &&
        Math.abs(small.baseline - l.baseline) <= 0.6 * l.size &&
        small.items.every((s) =>
          l.items.some((i) => Math.min(Math.abs(s.x - i.right), Math.abs(i.x - s.right)) <= 0.3 * l.size),
        ) &&
        !small.items.some((s) => l.items.some((i) => overlap(s.x, s.right, i.x, i.right) > 1)),
    );

    if (host) {
      host.items.push(...small.items.map((item) => ({ ...item, baseline: host.baseline })));
      lines = lines.filter((l) => l !== small);
      measureLine(host);
    }
  }

  const sizeNear = (y: number) => {
    const near = lines.find((l) => y >= l.baseline - 1.2 * l.maxSize && y <= l.baseline + 0.6 * l.maxSize);

    return near?.size;
  };

  // Lines drawn as blanks, bullets drawn as shapes, and specks of glyphs belong to the text.
  const looseGraphics: ReflowGraphic[] = [];

  for (const graphic of graphics) {
    const centerY = graphic.y + graphic.height / 2;

    if (!graphic.outline && isRule(graphic)) {
      const line = lines.find(
        (l) =>
          centerY >= l.baseline - 0.35 * l.size &&
          centerY <= l.baseline + 0.5 * l.size &&
          !l.items.some((item) => overlap(item.x, item.right, graphic.x, graphic.x + graphic.width) > 1),
      );

      // An underline running on between two words is not a blank.
      const underline =
        !!line &&
        line.items.some((item) => Math.abs(item.right - graphic.x) <= 0.3 * line.size) &&
        line.items.some((item) => Math.abs(item.x - (graphic.x + graphic.width)) <= 0.3 * line.size);

      if (underline) {
        continue;
      }

      if (line) {
        line.items.push({
          str: '_'.repeat(Math.max(3, Math.round(graphic.width / (0.556 * line.size)))),
          x: graphic.x,
          right: graphic.x + graphic.width,
          baseline: line.baseline,
          size: line.size,
          bold: false,
          italic: false,
          obscured: false,
        });
        measureLine(line);
        continue;
      }
    }

    const size = sizeNear(centerY);

    if (size && !graphic.outline && graphic.width <= 0.75 * size && graphic.height <= 0.75 * size) {
      const bulleted = lines.find((l) => {
        const first = Math.min(...l.items.map((item) => item.x));

        return (
          centerY >= l.baseline - 0.75 * l.size &&
          centerY <= l.baseline + 0.05 * l.size &&
          first >= graphic.x + graphic.width &&
          first - (graphic.x + graphic.width) <= 2.5 * l.size
        );
      });

      if (bulleted) {
        bulleted.items.push({
          str: '•',
          x: graphic.x,
          right: graphic.x + graphic.width,
          baseline: bulleted.baseline,
          size: bulleted.size,
          bold: false,
          italic: false,
          obscured: false,
        });
        measureLine(bulleted);
        continue;
      }
    }

    if (graphic.width <= 2.5 && graphic.height <= 2.5) {
      const speckOfText = lines.some(
        (l) =>
          graphic.x + graphic.width >= l.left - 2 &&
          graphic.x <= l.right + 2 &&
          centerY >= l.baseline - 1.25 * l.maxSize &&
          centerY <= l.baseline + 0.5 * l.maxSize,
      );

      if (speckOfText) {
        continue;
      }
    }

    looseGraphics.push(graphic);
  }

  // Fields sit on the line whose text they are centred on; the others stand on their own.
  const looseFields: ReflowFieldBox[] = [];

  for (const field of fields.filter((f) => f.page === page.pageNumber)) {
    const center = field.y + field.height / 2;

    let best: Line | null = null;
    let bestDistance = Infinity;

    for (const line of lines) {
      if (center < line.baseline - line.size * 0.95 - 4 || center > line.baseline + line.size * 0.3 + 4) {
        continue;
      }

      const distance = Math.abs(center - (line.baseline - line.size * 0.35));

      if (distance < bestDistance) {
        best = line;
        bestDistance = distance;
      }
    }

    if (best) {
      best.fields.push(field);
    } else {
      looseFields.push(field);
    }
  }

  lines.forEach(analyseLine);

  // Columns with a narrow gutter: gaps at the same place in three or more lines in a row.
  const sorted = [...lines].sort((a, b) => a.baseline - b.baseline);
  const gapsOf = (line: Line) => {
    const words = line.pieces.filter((piece) => piece.kind === 'text' || piece.inBlank);
    const gaps: { x0: number; x1: number }[] = [];

    for (let i = 1; i < words.length; i++) {
      if (words[i].x - words[i - 1].right >= 0.6 * line.size) {
        gaps.push({ x0: words[i - 1].right, x1: words[i].x });
      }
    }

    return gaps;
  };

  for (let i = 0; i + 2 < sorted.length; i++) {
    const run = [sorted[i], sorted[i + 1], sorted[i + 2]];
    const close = run.every((line, k) => k === 0 || line.baseline - run[k - 1].baseline <= 1.8 * line.size);

    if (!close) {
      continue;
    }

    const shared = gapsOf(run[0]).some((gap) =>
      run
        .slice(1)
        .every((line) => gapsOf(line).some((other) => overlap(gap.x0, gap.x1, other.x0, other.x1) >= 0.3 * line.size)),
    );

    if (shared) {
      run.forEach((line) => {
        line.complex = true;
      });
    }
  }

  const sizes = lines.map((line) => line.size);
  const typicalSize = mostCommon(sizes) || 10;

  // A large frame drawn around text (a page border, a box around a note) only decorates it. An empty box (space
  // to write in) or a small one (a checkbox) means something.
  const contentWidth = lines.length
    ? Math.max(...lines.map((l) => l.right)) - Math.min(...lines.map((l) => l.left))
    : page.width;

  const isFrame = (g: ReflowGraphic) =>
    g.outline &&
    g.width >= 0.4 * contentWidth &&
    g.height >= 3 * typicalSize &&
    lines.some((l) => {
      const box = lineBox(l);

      return l.left >= g.x && l.right <= g.x + g.width && box.top >= g.y && box.bottom <= g.y + g.height;
    });

  const elements: Element[] = [
    ...lines.map((line): Element => ({ kind: 'line', line, ...lineBand(line) })),
    ...looseGraphics
      .filter((g) => !isFrame(g))
      .map(
        (graphic): Element => ({
          kind: 'graphic',
          graphic,
          rule: isRule(graphic),
          top: graphic.y + Math.min(0.3, graphic.height / 4),
          bottom: graphic.y + graphic.height - Math.min(0.3, graphic.height / 4),
        }),
      ),
    ...looseFields.map(
      (field): Element => ({
        kind: 'field',
        field,
        top: field.y + field.height * 0.25,
        bottom: field.y + field.height * 0.75,
      }),
    ),
  ].sort((a, b) => a.top - b.top);

  // Elements that share any height sit side by side (or on top of each other): they are one cluster.
  const clusters: Cluster[] = [];

  for (const element of elements) {
    const last = clusters[clusters.length - 1];

    if (last && element.top < last.bottom) {
      last.elements.push(element);
      last.bottom = Math.max(last.bottom, element.bottom);
    } else {
      clusters.push({ kind: 'original', elements: [element], top: element.top, bottom: element.bottom });
    }
  }

  for (const cluster of clusters) {
    const [only] = cluster.elements;

    if (cluster.elements.length === 1 && only.kind === 'line' && !only.line.complex) {
      cluster.kind = 'text';
    } else if (cluster.elements.length === 1 && only.kind === 'field') {
      cluster.kind = 'field';
    } else if (cluster.elements.length === 1 && only.kind === 'graphic' && only.rule) {
      cluster.kind = 'rule';
    }
  }

  const textLines = clusters.flatMap((c) =>
    c.kind === 'text' && c.elements[0].kind === 'line' ? [c.elements[0].line] : [],
  );

  const column = textLines.length
    ? {
        left: mostCommon(textLines.map((l) => Math.round(l.left))),
        right: Math.max(...textLines.map((l) => l.right)),
      }
    : null;

  const centred = (line: Line) => {
    if (!column) {
      return false;
    }

    const leftGap = line.left - column.left;

    return leftGap > 20 && Math.abs(leftGap - (column.right - line.right)) < 14;
  };

  const lineOf = (cluster: Cluster) =>
    cluster.elements.length === 1 && cluster.elements[0].kind === 'line' ? cluster.elements[0].line : null;

  const linesOf = (cluster: Cluster) =>
    cluster.elements.flatMap((e) => (e.kind === 'line' ? [e.line] : [])).sort((a, b) => a.baseline - b.baseline);

  // The x-ranges the lines of a cluster occupy: two or more when it holds columns.
  const columnsOf = (cluster: Cluster) => {
    const ranges: { x0: number; x1: number }[] = [];

    for (const line of linesOf(cluster)) {
      for (const piece of line.pieces) {
        if (piece.kind === 'text') {
          ranges.push({ x0: piece.x, x1: piece.right });
        }
      }
    }

    ranges.sort((a, b) => a.x0 - b.x0);

    const merged: { x0: number; x1: number }[] = [];

    for (const range of ranges) {
      const last = merged[merged.length - 1];

      if (last && range.x0 <= last.x1 + COLUMN_GAP * typicalSize) {
        last.x1 = Math.max(last.x1, range.x1);
      } else {
        merged.push({ ...range });
      }
    }

    return merged;
  };

  const gapBetween = (a: Cluster, b: Cluster) => Math.max(b.top - a.bottom, a.top - b.bottom);

  /**
   * A line of text goes with the original next to it when it hangs off it (a table cell's second line, an
   * indented note), sits in one of its columns, or is squeezed between two parts of the original.
   */
  const belongsToOriginal = (index: number) => {
    const cluster = clusters[index];
    const line = lineOf(cluster);

    if (cluster.kind !== 'text' || !line) {
      return false;
    }

    const neighbours = [clusters[index - 1], clusters[index + 1]].filter(
      (c): c is Cluster => !!c && c.kind === 'original',
    );
    const close = neighbours.filter((c) => gapBetween(cluster, c) <= 1.2 * line.size);

    const hangsOff =
      !!column &&
      line.left > column.left + 2 * line.size &&
      !centred(line) &&
      close.some((c) => gapBetween(cluster, c) <= 0.9 * line.size);

    const inColumn = close.some((c) => {
      const columns = columnsOf(c);

      return (
        columns.length >= 2 &&
        columns.some((r) => line.left >= r.x0 - 0.5 * line.size && line.right <= r.x1 + 0.5 * line.size)
      );
    });

    const squeezed = neighbours.length === 2 && neighbours.every((c) => gapBetween(cluster, c) <= 1.0 * line.size);

    return hangsOff || inColumn || squeezed;
  };

  // A paragraph is shown whole, as text or as the original: never half of each.
  const keepParagraphsWhole = () => {
    let paragraph: Cluster[] = [];
    let first: Line | null = null;
    let previous: Line | null = null;
    let changes = false;

    const close = () => {
      if (paragraph.some((c) => c.kind === 'original') && paragraph.some((c) => c.kind !== 'original')) {
        paragraph.forEach((c) => {
          c.kind = 'original';
        });
        changes = true;
      }

      paragraph = [];
    };

    for (const cluster of clusters) {
      const lines = linesOf(cluster);
      const top = lines[0] ?? null;

      if (top && first && previous && continuesParagraph(previous, top, first, column)) {
        paragraph.push(cluster);
      } else {
        close();
        paragraph = top ? [cluster] : [];
        first = top;
      }

      previous = lines[lines.length - 1] ?? null;

      if (!top) {
        close();
        first = null;
      }
    }

    close();

    return changes;
  };

  let changed = true;

  while (changed) {
    changed = keepParagraphsWhole();

    for (let i = 0; i < clusters.length; i++) {
      if (belongsToOriginal(i)) {
        clusters[i].kind = 'original';
        changed = true;
      }
    }

    // Parts of the original close together (table rows, a form, its border lines) are shown as one slice; with
    // nothing but space between them, joining them never moves or hides anything.
    for (let i = 1; i < clusters.length; i++) {
      const previous = clusters[i - 1];
      const cluster = clusters[i];
      const gap = cluster.top - previous.bottom;

      const joins =
        (previous.kind === 'original' && cluster.kind === 'original' && gap <= 4 * typicalSize) ||
        (previous.kind === 'original' && cluster.kind === 'rule' && gap <= 1.2 * typicalSize) ||
        (previous.kind === 'rule' && cluster.kind === 'original' && gap <= 1.2 * typicalSize);

      if (joins) {
        previous.kind = 'original';
        previous.elements.push(...cluster.elements);
        previous.bottom = Math.max(previous.bottom, cluster.bottom);
        clusters.splice(i, 1);
        i--;
        changed = true;
      }
    }
  }

  return { page, clusters, column, sizes };
};

/** The box of an original cluster: everything in it, with a margin that stays clear of its neighbours. */
const originalBox = (layout: PageLayout, cluster: Cluster): ReflowBox => {
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;

  const include = (x0: number, y0: number, x1: number, y1: number) => {
    top = Math.min(top, y0);
    bottom = Math.max(bottom, y1);
    left = Math.min(left, x0);
    right = Math.max(right, x1);
  };

  for (const element of cluster.elements) {
    if (element.kind === 'line') {
      const box = lineBox(element.line);

      include(element.line.left, box.top, element.line.right, box.bottom);

      for (const field of element.line.fields) {
        include(field.x, field.y, field.x + field.width, field.y + field.height);
      }
    } else if (element.kind === 'graphic') {
      const g = element.graphic;

      include(g.x, g.y, g.x + g.width, g.y + g.height);
    } else {
      const f = element.field;

      include(f.x, f.y, f.x + f.width, f.y + f.height);
    }
  }

  const { page } = layout;
  const index = layout.clusters.indexOf(cluster);
  const above = layout.clusters[index - 1];
  const below = layout.clusters[index + 1];
  const margin = 4;

  const clearAbove = above ? Math.max(0, (top - clusterInkBottom(above)) / 2) : margin;
  const clearBelow = below ? Math.max(0, (clusterInkTop(below) - bottom) / 2) : margin;

  const y0 = Math.max(0, top - Math.min(margin, clearAbove));
  const y1 = Math.min(page.height, bottom + Math.min(margin, clearBelow));
  const x0 = Math.max(0, left - margin);
  const x1 = Math.min(page.width, right + margin);

  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

const clusterInkTop = (cluster: Cluster) =>
  Math.min(
    ...cluster.elements.map((e) =>
      e.kind === 'line' ? lineBox(e.line).top : e.kind === 'graphic' ? e.graphic.y : e.field.y,
    ),
  );

const clusterInkBottom = (cluster: Cluster) =>
  Math.max(
    ...cluster.elements.map((e) =>
      e.kind === 'line'
        ? lineBox(e.line).bottom
        : e.kind === 'graphic'
          ? e.graphic.y + e.graphic.height
          : e.field.y + e.field.height,
    ),
  );

/** The words in front of a field on its line: "Signature: ______" gives "Signature". */
const labelOf = (line: Line, fieldId: number) => {
  const index = line.pieces.findIndex((piece) => piece.kind === 'field' && piece.fieldId === fieldId);
  const before: Piece[] = [];

  for (let i = index - 1; i >= 0; i--) {
    const piece = line.pieces[i];
    const next = line.pieces[i + 1];

    // A label ending in a colon may stand further off ("Date:      ________").
    const reach = before.length === 0 && piece.kind === 'text' && /:\s*$/.test(piece.text) ? 6 : COLUMN_GAP;

    if (piece.kind === 'field' || next.x - piece.right > reach * line.size) {
      break;
    }

    before.unshift(piece);
  }

  const words = textOf(before)
    .replace(/_{2,}/g, ' ')
    .replace(/[\s:]+$/, '')
    .trim();

  if (!words) {
    return null;
  }

  return words.length > 40 ? `…${words.slice(-40).replace(/^\S*\s/, '')}` : words;
};

/** A blank to write on ("________") is as long as the page had room for; on a phone it fits on a line. */
const shortenBlanks = (text: string) => text.replace(/_{17,}/g, '_'.repeat(16));

/**
 * Text of a line as runs: words joined with single spaces, a run per style, fields in place. Parts of one text
 * item touch, so a blank's neighbours keep the item's own spacing ("$____" stays "$" + value).
 */
const runsOfLine = (line: Line): ReflowRun[] => {
  const runs: ReflowRun[] = [];
  let previous: Piece | null = null;

  const pushText = (text: string, bold: boolean, italic: boolean, filled: boolean) => {
    const last = runs[runs.length - 1];

    if (last?.kind === 'text' && last.bold === bold && last.italic === italic && last.filled === filled) {
      last.text = shortenBlanks((last.text + text).replace(/ {2,}/g, ' '));
    } else {
      runs.push({ kind: 'text', text: shortenBlanks(text), bold, italic, filled });
    }
  };

  for (const piece of line.pieces) {
    const text = piece.kind === 'text' ? (piece.filled ? piece.text.trim() : piece.text.replace(/\s+/g, ' ')) : '';
    const spaced = (previous?.kind === 'text' && /\s$/.test(previous.text)) || /^\s/.test(text);

    if (previous && !spaced && piece.x - previous.right > 0.15 * line.size) {
      const last = runs[runs.length - 1];

      if (last?.kind === 'text' && !last.filled) {
        last.text += ' ';
      } else {
        pushText(' ', false, false, false);
      }
    }

    if (piece.kind === 'field') {
      runs.push({ kind: 'field', fieldId: piece.fieldId });
    } else {
      pushText(text, piece.bold, piece.italic, piece.filled);
    }

    previous = piece;
  }

  return runs;
};

const lastWords = (line: Line) => {
  const last = line.pieces[line.pieces.length - 1];

  return last?.kind === 'text' ? last.text.trim() : '';
};

const firstWords = (line: Line) => {
  const first = line.pieces[0];

  return first?.kind === 'text' ? first.text.trim() : '';
};

/**
 * Whether a line carries on the paragraph above it: the line above was wrapped (it reaches the right edge) or
 * the sentence plainly carries on (no full stop, this line starts in lower case or with a field), or both are
 * lines of a centred title. Headings, list items and "Label: [field]" rows stay on their own.
 */
const continuesParagraph = (
  previous: Line,
  line: Line,
  first: Line,
  column: { left: number; right: number } | null,
) => {
  const col = column ?? { left: line.left, right: line.right };
  const width = Math.max(1, col.right - col.left);
  const samePage = line.page === previous.page;
  const gap = line.baseline - previous.baseline;

  if (listItemOf(line) || Math.abs(line.size - previous.size) >= 0.6) {
    return false;
  }

  // A list item's later lines line up with its text, not its marker.
  const hanging = listItemOf(first);
  const alignedLeft =
    Math.abs(line.left - first.left) <= 6 || (!!hanging && Math.abs(line.left - hanging.textLeft) <= 6);

  // A wrapped line carries on at the usual line spacing; a sentence that plainly carries on may sit a little
  // lower (a line holding a field is taller).
  const hasField = (l: Line) => l.pieces.some((piece) => piece.kind === 'field');
  const lineSpacing = hasField(previous) || hasField(line) ? 2.3 : 1.75;
  // Wrapped means words reached the edge: a "Label: [field]" row whose field reaches it is not wrapped.
  const wrapped =
    previous.pieces[previous.pieces.length - 1]?.kind === 'text' &&
    previous.right >= col.right - width * 0.12 &&
    (!samePage || gap <= previous.size * lineSpacing);
  const sentenceCarriesOn =
    !SENTENCE_END.test(lastWords(previous)) &&
    (line.pieces[0]?.kind === 'field' || /^[a-z(“"]/.test(firstWords(line))) &&
    (!samePage || gap <= previous.size * 2.3);

  const centred = (l: Line) => {
    const leftGap = l.left - col.left;

    return leftGap > 20 && Math.abs(leftGap - (col.right - l.right)) < 14;
  };
  const titleCarriesOn = samePage && centred(previous) && centred(line) && gap <= previous.size * 1.6;

  return titleCarriesOn || (alignedLeft && (wrapped || sentenceCarriesOn));
};

/** For a line that starts a list item, where the item's text starts after its marker (its hanging indent). */
const listItemOf = (line: Line) => {
  const [first, second] = line.pieces;

  if (first?.kind !== 'text') {
    return null;
  }

  const text = first.text.trim();

  if (MARKER.test(text) && second && second.x - first.right >= 0.2 * line.size) {
    return { textLeft: second.x };
  }

  const marker = text.match(LIST_MARKER)?.[0];

  if (!marker) {
    return null;
  }

  const width = (value: string) => [...value].reduce((sum, char) => sum + charWidth(char), 0);

  return { textLeft: first.x + ((first.right - first.x) * width(marker)) / Math.max(1, width(first.text)) };
};

type FlowEntry =
  | { kind: 'line'; line: Line }
  | { kind: 'field'; field: ReflowFieldBox; page: number }
  | { kind: 'break' };

/** Lays out the document: paragraphs of text, slices of the original pages, and rules between them. */
export const buildReflow = (pages: ReflowPage[], fields: ReflowFieldBox[]): ReflowLayout => {
  const layouts = pages.map((page) => layoutPage(page, fields));
  const bodySize = mostCommon(layouts.flatMap((l) => l.sizes)) || 10;

  const blocks: ReflowBlock[] = [];

  type TextBlock = Extract<ReflowBlock, { kind: 'text' }> & { first: Line | null };

  let previous: Line | null = null;
  let block: TextBlock | null = null;

  const addToFlow = (entry: FlowEntry, column: { left: number; right: number } | null) => {
    if (entry.kind === 'break') {
      previous = null;
      block = null;
      return;
    }

    if (entry.kind === 'field') {
      block = {
        kind: 'text',
        page: entry.page,
        runs: [{ kind: 'field', fieldId: entry.field.id }],
        scale: 1,
        align: 'left',
        indent: false,
        first: null,
      };
      blocks.push(block);
      previous = null;
      return;
    }

    const line = entry.line;
    const col = column ?? { left: line.left, right: line.right };
    const current = block as TextBlock | null;
    const continues = !!previous && !!current?.first && continuesParagraph(previous, line, current.first, column);

    const runs = runsOfLine(line);

    if (continues && current) {
      const last = current.runs[current.runs.length - 1];
      const first = runs[0];

      const endsInSpace = last?.kind === 'text' && /\s$/.test(last.text);
      const startsWithSpace = first?.kind === 'text' && /^\s/.test(first.text);

      if (last && first && !endsInSpace && !startsWithSpace) {
        current.runs.push({ kind: 'text', text: ' ', bold: false, italic: false, filled: false });
      }

      current.runs.push(...runs);
    } else {
      const leftGap = line.left - col.left;
      const rightGap = col.right - line.right;

      block = {
        kind: 'text',
        page: line.page,
        runs,
        scale: Math.min(1.5, Math.max(0.8, line.size / bodySize)),
        align: leftGap > 20 && Math.abs(leftGap - rightGap) < 14 ? 'center' : 'left',
        indent: leftGap > 6 && Math.abs(leftGap - rightGap) >= 14,
        first: line,
      };

      blocks.push(block);
    }

    previous = line;
  };

  for (const layout of layouts) {
    for (const cluster of layout.clusters) {
      if (cluster.kind === 'text') {
        const element = cluster.elements[0] as Extract<Element, { kind: 'line' }>;

        addToFlow({ kind: 'line', line: element.line }, layout.column);
        continue;
      }

      if (cluster.kind === 'field') {
        const element = cluster.elements[0] as Extract<Element, { kind: 'field' }>;

        addToFlow({ kind: 'field', field: element.field, page: layout.page.pageNumber }, layout.column);
        continue;
      }

      addToFlow({ kind: 'break' }, layout.column);

      if (cluster.kind === 'rule') {
        blocks.push({ kind: 'rule', page: layout.page.pageNumber });
        continue;
      }

      const box = originalBox(layout, cluster);
      const labels: Record<number, string> = {};
      const inside: ReflowFieldBox[] = [];

      for (const element of cluster.elements) {
        if (element.kind === 'line') {
          for (const field of element.line.fields) {
            inside.push(field);

            const label = labelOf(element.line, field.id);

            if (label) {
              labels[field.id] = label;
            }
          }
        } else if (element.kind === 'field') {
          inside.push(element.field);
        }
      }

      inside.sort((a, b) => a.y - b.y || a.x - b.x);

      blocks.push({
        kind: 'original',
        page: layout.page.pageNumber,
        box,
        fieldIds: inside.map((field) => field.id),
        labels,
      });
    }
  }

  // Merge runs of the same style that the line joins split, and trim the ends.
  const tidy = blocks.map((b): ReflowBlock => {
    if (b.kind !== 'text') {
      return b;
    }

    const { first: _first, ...rest } = b as TextBlock;
    const runs: ReflowRun[] = [];

    for (const run of rest.runs) {
      const last = runs[runs.length - 1];

      if (
        run.kind === 'text' &&
        last?.kind === 'text' &&
        last.bold === run.bold &&
        last.italic === run.italic &&
        last.filled === run.filled
      ) {
        last.text = (last.text + run.text).replace(/ {2,}/g, ' ');
      } else {
        runs.push(run.kind === 'text' ? { ...run } : run);
      }
    }

    const first = runs[0];
    const last = runs[runs.length - 1];

    if (first?.kind === 'text') {
      first.text = first.text.trimStart();
    }

    if (last?.kind === 'text') {
      last.text = last.text.trimEnd();
    }

    return { ...rest, runs: runs.filter((r) => r.kind === 'field' || r.text.length > 0) };
  });

  return { blocks: tidy.filter((b) => b.kind !== 'text' || b.runs.length > 0), bodySize };
};
