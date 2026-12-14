import { getBoundingClientRect } from '@documenso/lib/client-only/get-bounding-client-rect';
import { PDF_VIEWER_PAGE_CONTAINER_SELECTOR } from '@documenso/lib/constants/pdf-viewer';
import { useEffect, useRef, useState } from 'react';

import { useLatestRef } from './use-latest-ref';

type RectBounds = {
  top: number;
  left: number;
  right: number;
  bottom: number;
};

type CachedPageRect = {
  page: RectBounds;
  visible: RectBounds;
};

type PlacementBounds = {
  width: number;
  height: number;
};

type UsePlacementPreviewOptions = {
  isActive: boolean;
  pageSelector: string;
  boundsRef: React.RefObject<PlacementBounds>;
  onPlace: (event: MouseEvent) => void;
};

/**
 * Given a mouse event, find the nearest element found by the provided selector.
 */
const getPage = (event: MouseEvent, pageSelector: string) => {
  if (!(event.target instanceof HTMLElement)) {
    return null;
  }

  const target = event.target;

  // Konva's canvas is a sibling of the page image inside the page container, so
  // checking the shared container avoids falling back to `elementsFromPoint`.
  const $page =
    target.closest<HTMLElement>(pageSelector) ??
    target.closest<HTMLElement>(PDF_VIEWER_PAGE_CONTAINER_SELECTOR)?.querySelector<HTMLElement>(pageSelector) ??
    document.elementsFromPoint(event.clientX, event.clientY).find((el) => el.matches(pageSelector));

  if (!$page) {
    return null;
  }

  return $page;
};

/**
 * Provided a page and a field, calculate the position of the field
 * as a percentage of the page width and height.
 */
const getFieldPosition = ($page: HTMLElement, $field: HTMLElement) => {
  const { top: pageTop, left: pageLeft, height: pageHeight, width: pageWidth } = getBoundingClientRect($page);
  const { top: fieldTop, left: fieldLeft, height: fieldHeight, width: fieldWidth } = getBoundingClientRect($field);

  return {
    x: ((fieldLeft - pageLeft) / pageWidth) * 100,
    y: ((fieldTop - pageTop) / pageHeight) * 100,
    width: (fieldWidth / pageWidth) * 100,
    height: (fieldHeight / pageHeight) * 100,
  };
};

/**
 * Given a mouse event, determine if the mouse is within the bounds of the
 * provided page element.
 *
 * @param mouseWidth The artifical width of the mouse.
 * @param mouseHeight The artifical height of the mouse.
 */
const isWithinPageBounds = (event: MouseEvent, $page: Element | null, mouseWidth = 0, mouseHeight = 0) => {
  if (!$page) {
    return false;
  }

  const { top, left, height, width } = $page.getBoundingClientRect();

  const halfMouseWidth = mouseWidth / 2;
  const halfMouseHeight = mouseHeight / 2;

  if (event.clientY > top + height - halfMouseHeight || event.clientY < top + halfMouseHeight) {
    return false;
  }

  if (event.clientX > left + width - halfMouseWidth || event.clientX < left + halfMouseWidth) {
    return false;
  }

  return true;
};

const getClipBounds = ($element: Element): RectBounds => {
  let top = 0;
  let left = 0;
  let right = window.innerWidth;
  let bottom = window.innerHeight;

  let $current = $element.parentElement;

  while ($current && $current !== document.body && $current !== document.documentElement) {
    const style = window.getComputedStyle($current);
    const isClippingX = style.overflowX !== 'visible';
    const isClippingY = style.overflowY !== 'visible';

    if (isClippingX || isClippingY) {
      const rect = $current.getBoundingClientRect();

      if (isClippingX) {
        left = Math.max(left, rect.left);
        right = Math.min(right, rect.right);
      }

      if (isClippingY) {
        top = Math.max(top, rect.top);
        bottom = Math.min(bottom, rect.bottom);
      }
    }

    $current = $current.parentElement;
  }

  return { top, left, right, bottom };
};

const readCachedPageRects = (pageSelector: string): CachedPageRect[] => {
  const $pages = document.querySelectorAll(pageSelector);

  if ($pages.length === 0) {
    return [];
  }

  const clip = getClipBounds($pages[0]);
  const cachedRects: CachedPageRect[] = [];

  for (const $page of $pages) {
    const rect = $page.getBoundingClientRect();

    const visible: RectBounds = {
      top: Math.max(rect.top, clip.top),
      left: Math.max(rect.left, clip.left),
      right: Math.min(rect.right, clip.right),
      bottom: Math.min(rect.bottom, clip.bottom),
    };

    if (visible.right <= visible.left || visible.bottom <= visible.top) {
      continue;
    }

    cachedRects.push({
      page: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
      },
      visible,
    });
  }

  return cachedRects;
};

const isPointWithinCachedPages = (
  clientX: number,
  clientY: number,
  rects: CachedPageRect[],
  mouseWidth: number,
  mouseHeight: number,
) => {
  const halfWidth = mouseWidth / 2;
  const halfHeight = mouseHeight / 2;

  for (const { page, visible } of rects) {
    if (clientX < visible.left || clientX > visible.right || clientY < visible.top || clientY > visible.bottom) {
      continue;
    }

    if (
      clientY <= page.bottom - halfHeight &&
      clientY >= page.top + halfHeight &&
      clientX <= page.right - halfWidth &&
      clientX >= page.left + halfWidth
    ) {
      return true;
    }
  }

  return false;
};

/**
 * Tracks a floating placement preview with `translate3d` on a DOM ref and cached
 * page rects so `mousemove` never triggers React re-renders or layout flushes.
 */
export const usePlacementPreview = ({ isActive, pageSelector, boundsRef, onPlace }: UsePlacementPreviewOptions) => {
  const previewRef = useRef<HTMLDivElement | null>(null);
  const onPlaceRef = useLatestRef(onPlace);

  const [isWithinBounds, setIsWithinBounds] = useState(false);

  useEffect(() => {
    if (!isActive) {
      setIsWithinBounds(false);
      return;
    }

    let cachedPageRects: CachedPageRect[] | null = null;
    let rafId: number | null = null;
    let latestClientX = 0;
    let latestClientY = 0;
    let lastIsWithinBounds = false;

    const invalidatePageRects = () => {
      cachedPageRects = null;
    };

    const flushMouseMove = () => {
      rafId = null;

      const { width, height } = boundsRef.current;
      const $preview = previewRef.current;

      if ($preview) {
        const x = latestClientX - width / 2;
        const y = latestClientY - height / 2;

        $preview.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        $preview.dataset.ready = 'true';
      }

      if (cachedPageRects === null) {
        const measured = readCachedPageRects(pageSelector);

        if (measured.length > 0) {
          cachedPageRects = measured;
        }
      }

      const nextIsWithinBounds =
        cachedPageRects !== null &&
        isPointWithinCachedPages(latestClientX, latestClientY, cachedPageRects, width, height);

      if (nextIsWithinBounds !== lastIsWithinBounds) {
        lastIsWithinBounds = nextIsWithinBounds;
        setIsWithinBounds(nextIsWithinBounds);
      }
    };

    const onMouseMove = (event: MouseEvent) => {
      latestClientX = event.clientX;
      latestClientY = event.clientY;

      if (rafId === null) {
        rafId = window.requestAnimationFrame(flushMouseMove);
      }
    };

    const onMouseUp = (event: MouseEvent) => {
      onPlaceRef.current(event);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('scroll', invalidatePageRects, { capture: true, passive: true });
    window.addEventListener('resize', invalidatePageRects, { passive: true });

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }

      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('scroll', invalidatePageRects, { capture: true });
      window.removeEventListener('resize', invalidatePageRects);
    };
  }, [isActive, pageSelector, boundsRef]);

  return {
    previewRef,
    isWithinBounds,
  };
};

export const useDocumentElement = () => {
  return {
    getPage,
    getFieldPosition,
    isWithinPageBounds,
  };
};
