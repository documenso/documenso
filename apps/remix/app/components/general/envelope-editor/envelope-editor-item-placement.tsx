import { getBoundingClientRect } from '@documenso/lib/client-only/get-bounding-client-rect';
import { useDocumentElement } from '@documenso/lib/client-only/hooks/use-document-element';
import { useLatestRef } from '@documenso/lib/client-only/hooks/use-latest-ref';
import { PDF_VIEWER_PAGE_SELECTOR } from '@documenso/lib/constants/pdf-viewer';
import { getRecipientColorStyles, type TRecipientColor } from '@documenso/ui/lib/recipient-colors';
import { cn } from '@documenso/ui/lib/utils';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { useEnvelopeEditorPlacement } from './use-envelope-editor-placement';

const MIN_HEIGHT_PX = 12;
const MIN_WIDTH_PX = 36;

export const DEFAULT_PLACEMENT_HEIGHT_PX = MIN_HEIGHT_PX * 2.5;
export const DEFAULT_PLACEMENT_WIDTH_PX = MIN_WIDTH_PX * 2.5;

export type PlacementBounds = {
  width: number;
  height: number;
};

export type PlacementLocation = {
  page: number;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
};

const DEFAULT_PLACEMENT_BOUNDS: PlacementBounds = {
  width: DEFAULT_PLACEMENT_WIDTH_PX,
  height: DEFAULT_PLACEMENT_HEIGHT_PX,
};

const getDefaultPlacementBounds = () => DEFAULT_PLACEMENT_BOUNDS;

type EnvelopeEditorPaletteButtonProps = {
  isSelected: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onPick: () => void;
  className?: string;
  children: ReactNode;
};

export const EnvelopeEditorPaletteButton = ({
  isSelected,
  disabled,
  onSelect,
  onPick,
  className,
  children,
}: EnvelopeEditorPaletteButtonProps) => (
  <button
    disabled={disabled}
    type="button"
    onClick={() => {
      onSelect();
      onPick();
    }}
    onMouseDown={(event) => {
      if (event.button === 0) {
        onSelect();
      }
    }}
    data-placement-keep=""
    data-selected={isSelected ? true : undefined}
    className={cn(
      'group flex h-10 cursor-pointer items-center justify-center rounded-lg border border-border px-4 transition-colors md:h-12',
      className,
    )}
  >
    {children}
  </button>
);

type EnvelopeEditorItemPlacementProps = {
  label: string;
  colorKey: TRecipientColor;
  labelClassName?: string;
  getBounds?: ($page: Element | null) => PlacementBounds;
  onPlace: (location: PlacementLocation) => void;
  onCancel: () => void;
};

export const EnvelopeEditorItemPlacement = ({
  label,
  colorKey,
  labelClassName,
  getBounds = getDefaultPlacementBounds,
  onPlace,
  onCancel,
}: EnvelopeEditorItemPlacementProps) => {
  const { getPage, isWithinPageBounds } = useDocumentElement();
  const getBoundsRef = useLatestRef(getBounds);

  const [coords, setCoords] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [isWithinBounds, setIsWithinBounds] = useState(false);

  const onMouseMove = useCallback(
    (event: MouseEvent) => {
      const $page = getPage(event, PDF_VIEWER_PAGE_SELECTOR);
      const bounds = getBoundsRef.current($page);

      setIsWithinBounds(isWithinPageBounds(event, PDF_VIEWER_PAGE_SELECTOR));
      setCoords({
        x: event.clientX - bounds.width / 2,
        y: event.clientY - bounds.height / 2,
        ...bounds,
      });
    },
    [getPage, isWithinPageBounds],
  );

  useEnvelopeEditorPlacement({
    onCancel,
    onPlace: ($page, point) => {
      const bounds = getBoundsRef.current($page);
      const { top, left, height, width } = getBoundingClientRect($page);
      const page = parseInt($page.getAttribute('data-page-number') ?? '1', 10);

      const pageWidth = (bounds.width / width) * 100;
      const pageHeight = (bounds.height / height) * 100;

      const positionX = Math.min(
        Math.max(((point.pageX - left) / width) * 100 - pageWidth / 2, 0),
        Math.max(0, 100 - pageWidth),
      );
      const positionY = Math.min(
        Math.max(((point.pageY - top) / height) * 100 - pageHeight / 2, 0),
        Math.max(0, 100 - pageHeight),
      );

      onPlace({
        page,
        positionX,
        positionY,
        width: pageWidth,
        height: pageHeight,
      });
    },
  });

  useEffect(() => {
    window.addEventListener('mousemove', onMouseMove);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
    };
  }, [onMouseMove]);

  if (!coords) {
    return null;
  }

  return createPortal(
    <div
      className={cn(
        'pointer-events-none fixed z-50 flex cursor-pointer flex-col items-center justify-center rounded-[2px] bg-white font-noto text-muted-foreground ring-2 transition duration-200 [container-type:size] dark:text-muted [@media(pointer:coarse)]:hidden',
        getRecipientColorStyles(colorKey).base,
        labelClassName,
        {
          '-rotate-6 scale-90 opacity-50 dark:bg-black/20': !isWithinBounds,
          'dark:text-black/60': isWithinBounds,
        },
      )}
      style={{
        top: coords.y,
        left: coords.x,
        height: coords.height,
        width: coords.width,
      }}
    >
      <span className="text-[clamp(0.425rem,25cqw,0.825rem)]">{label}</span>
    </div>,
    document.body,
  );
};
