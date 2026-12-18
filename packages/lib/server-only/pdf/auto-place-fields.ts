import { DEFAULT_STANDARD_FONT_SIZE } from '@documenso/lib/constants/pdf';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import type { TEnvelopeFieldAndMeta } from '@documenso/lib/types/field-meta';
import { clampPercentageBox, type Rect, toPercentageBox } from '@documenso/lib/utils/geometry';
import { logger } from '@documenso/lib/utils/logger';
import { compareRecipientSigningPosition } from '@documenso/lib/utils/recipients';
import { PDF, rgb } from '@libpdf/core';
import type { EnvelopeItem, Prisma, Recipient } from '@prisma/client';

import { parseFieldPlaceholder } from './helpers';

export type BoundingBox = Rect;

const PLACEHOLDER_REGEX = /\{\{[^}]+\}\}/g;
const DEFAULT_FIELD_HEIGHT_PERCENT = 2;
const MIN_HEIGHT_THRESHOLD = 0.01;
const SELECTION_FIELD_PADDING = 8;

/**
 * Draw white rectangles over specified regions in a loaded PDF document.
 *
 * Mutates the PDF in place. Coordinates use bottom-left origin (standard PDF coordinates).
 */
export const whiteoutRegions = (pdfDoc: PDF, regions: Array<{ pageIndex: number; bbox: BoundingBox }>): void => {
  const pages = pdfDoc.getPages();

  for (const { pageIndex, bbox } of regions) {
    const page = pages[pageIndex];

    page.drawRectangle({
      x: bbox.x,
      y: bbox.y,
      width: bbox.width,
      height: bbox.height,
      color: rgb(1, 1, 1),
      borderColor: rgb(1, 1, 1),
      borderWidth: 2,
    });
  }
};

export type PlaceholderInfo = {
  recipientIndex: number;
  fieldAndMeta: TEnvelopeFieldAndMeta;
  pageIndex: number;
  bbox: BoundingBox;
  pageWidth: number;
  pageHeight: number;
};

type ExtractPlaceholdersLogContext = {
  envelopeId?: string;
  fileName?: string;
};

/**
 * Extract placeholders from a PDF and remove them from the document.
 *
 * Returns the cleaned PDF buffer and the extracted placeholders. If no
 * placeholders are found the original buffer is returned as-is.
 */
export const extractPdfPlaceholders = async (
  pdf: Buffer,
  logContext?: ExtractPlaceholdersLogContext,
): Promise<{ cleanedPdf: Buffer; placeholders: PlaceholderInfo[] }> => {
  const pdfDoc = await PDF.load(new Uint8Array(pdf));
  const placeholders: PlaceholderInfo[] = [];

  for (const page of pdfDoc.getPages()) {
    for (const match of page.findText(PLACEHOLDER_REGEX)) {
      try {
        const parsed = parseFieldPlaceholder(match.text.slice(2, -2));

        if (!parsed) {
          continue;
        }

        placeholders.push({
          ...parsed,
          pageIndex: page.index,
          bbox: match.bbox,
          pageWidth: page.width,
          pageHeight: page.height,
        });
      } catch (error) {
        if (!(error instanceof AppError)) {
          throw error;
        }

        // PDF text can contain private values. Log only the location and validation failure.
        logger.warn(
          {
            ...logContext,
            page: page.index + 1,
            x: match.bbox.x,
            y: match.bbox.y,
            reason: error.message,
          },
          'Skipping placeholder with invalid field metadata',
        );
      }
    }
  }

  if (placeholders.length === 0) {
    return { cleanedPdf: pdf, placeholders };
  }

  whiteoutRegions(pdfDoc, placeholders);

  return { cleanedPdf: Buffer.from(await pdfDoc.save()), placeholders };
};

export const getPlaceholderRecipientIds = (recipients: Pick<Recipient, 'id' | 'signingOrder'>[]) => {
  const ordered = [...recipients].sort((a, b) => compareRecipientSigningPosition(a, b) || a.id - b.id);

  return new Map(ordered.map(({ id }, index) => [index + 1, id]));
};

/**
 * Convert pre-extracted PlaceholderInfo[] to field creation inputs.
 *
 * Pure data transform — converts point-based coordinates to percentages and
 * resolves recipient references via `recipientIds`. No DB calls.
 */
export const convertPlaceholdersToFieldInputs = (
  placeholders: PlaceholderInfo[],
  item: Pick<EnvelopeItem, 'id' | 'envelopeId'>,
  recipientIds: Map<number, number>,
): Prisma.FieldCreateManyInput[] => {
  return placeholders.map((p) => {
    const recipientId = recipientIds.get(p.recipientIndex);

    if (recipientId === undefined) {
      throw new AppError(AppErrorCode.INVALID_BODY, {
        message: `Recipient placeholder r${p.recipientIndex} is out of range. Provided ${recipientIds.size} recipient(s).`,
      });
    }

    const { fieldMeta } = p.fieldAndMeta;
    const x = Math.max(0, Math.min(p.bbox.x, p.pageWidth));
    const width = Math.max(0, Math.min(p.bbox.width, p.pageWidth - x));
    let { height } = p.bbox;
    // LibPDF measures from the bottom of the page, the editor from the top.
    let y = p.pageHeight - p.bbox.y - height;

    // A one-line placeholder can be shorter than the controls. Only expand the field, never the PDF whiteout.
    if (fieldMeta?.type === 'checkbox' || fieldMeta?.type === 'radio' || fieldMeta?.type === 'dropdown') {
      const rows =
        fieldMeta.type === 'dropdown' || fieldMeta.direction === 'horizontal' ? 1 : (fieldMeta.values?.length ?? 1);
      const rowHeight = (fieldMeta.fontSize ?? DEFAULT_STANDARD_FONT_SIZE) + 2;
      height = Math.min(p.pageHeight, Math.max(height, rows * rowHeight + 2 * SELECTION_FIELD_PADDING));
    }

    if ((height / p.pageHeight) * 100 <= MIN_HEIGHT_THRESHOLD) {
      height = (DEFAULT_FIELD_HEIGHT_PERCENT / 100) * p.pageHeight;
    }

    height = Math.min(height, p.pageHeight);
    y = Math.max(0, Math.min(y, p.pageHeight - height));

    const box = clampPercentageBox(
      toPercentageBox({ x, y, width, height }, { width: p.pageWidth, height: p.pageHeight }),
    );

    return {
      ...p.fieldAndMeta,
      envelopeId: item.envelopeId,
      envelopeItemId: item.id,
      customText: '',
      inserted: false,
      recipientId,
      page: p.pageIndex + 1,
      ...box,
    };
  });
};
