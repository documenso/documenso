import { useLatestRef } from '@documenso/lib/client-only/hooks/use-latest-ref';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import {
  PDF_VIEWER_CONTENT_SELECTOR,
  PDF_VIEWER_PAGE_SELECTOR,
  PDF_VIEWER_TOOLBAR_SELECTOR,
} from '@documenso/lib/constants/pdf-viewer';
import { useCallback, useEffect, useState } from 'react';

import type { ContentDragDropItem } from './envelope-editor-content-drag-drop';
import type { FieldDragDropItem } from './envelope-editor-fields-drag-drop';

export type PendingPlacement =
  | { kind: 'field'; item: FieldDragDropItem }
  | { kind: 'content'; item: ContentDragDropItem };

export type PlacementPoint = {
  target: EventTarget | null;
  clientX: number;
  clientY: number;
  pageX: number;
  pageY: number;
};

const PLACEMENT_KEEP_SELECTOR = `[data-placement-keep], ${PDF_VIEWER_TOOLBAR_SELECTOR}`;

const OPEN_PLACEMENT_PICKER_SELECTOR = '[data-placement-picker][data-state="open"]';

const TOUCH_TAP_SLOP_PX = 10;

const getPageAtPoint = ($target: Element, clientX: number, clientY: number) =>
  $target.closest(PDF_VIEWER_PAGE_SELECTOR) ??
  document.elementsFromPoint(clientX, clientY).find((element) => element.matches(PDF_VIEWER_PAGE_SELECTOR)) ??
  null;

export const usePendingPlacement = () => {
  const { setIsPlacingItem } = useCurrentEnvelopeEditor();
  const [pendingPlacement, setPendingPlacement] = useState<PendingPlacement | null>(null);

  const isPlacing = pendingPlacement !== null;
  const cancelPlacement = useCallback(() => setPendingPlacement(null), []);

  useEffect(() => {
    setIsPlacingItem(isPlacing);

    return () => setIsPlacingItem(false);
  }, [isPlacing, setIsPlacingItem]);

  useEffect(() => {
    if (!isPlacing) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        cancelPlacement();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPlacing, cancelPlacement]);

  return {
    pendingPlacement,
    isPlacing,
    setPendingPlacement,
    cancelPlacement,
  };
};

type UseEnvelopeEditorPlacementOptions = {
  onPlace: ($page: Element, point: PlacementPoint) => void;
  onCancel: () => void;
};

/**
 * Resolves the release of a mouse click (`mouseup`) or touch tap (`touchend`) while an item
 * waits to be placed: on the PDF it places the item, on a `data-placement-keep` control it does
 * nothing, anywhere else it cancels.
 *
 * Mouse uses `mouseup` (not `pointerup`) and touch uses `touchend` so both run on `window` after
 * Konva's canvas `click`/`tap` handlers; placing earlier lets Konva's empty-stage click clear the
 * new item's selection. Touch cannot rely on compatibility `mouseup` because Konva cancels
 * `touchstart` on its shapes, and keeping touch purely on Touch Events avoids iOS Safari's
 * `touchstart`-before-`pointerdown` ordering. Keep-zones are matched on the event target rather
 * than calling `stopPropagation`, because Konva finishes drags and marquees on `window` `mouseup`.
 */
export const useEnvelopeEditorPlacement = ({ onPlace, onCancel }: UseEnvelopeEditorPlacementOptions) => {
  const latest = useLatestRef({ onPlace, onCancel });

  useEffect(() => {
    let didPressStartOnOpenPicker = false;
    let activeTouchId: number | null = null;
    let isMultiTouch = false;
    let touchStart = { x: 0, y: 0 };
    let ignoreMouseUntilNextMouseDown = false;

    const resolveRelease = (point: PlacementPoint) => {
      if (didPressStartOnOpenPicker) {
        return;
      }

      const $target = point.target instanceof Element ? point.target : null;

      if ($target?.closest(PLACEMENT_KEEP_SELECTOR)) {
        return;
      }

      const $page = $target?.closest(PDF_VIEWER_CONTENT_SELECTOR)
        ? getPageAtPoint($target, point.clientX, point.clientY)
        : null;

      if (!$page) {
        latest.current.onCancel();
        return;
      }

      latest.current.onPlace($page, point);
    };

    // A press which starts while a `data-placement-picker` popover is open only dismisses it.
    // Radix closes the popover on `pointerdown` for a mouse but on `click` for touch, so whether
    // it was open has to be read when the press starts.
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        return;
      }

      ignoreMouseUntilNextMouseDown = false;
      didPressStartOnOpenPicker = document.querySelector(OPEN_PLACEMENT_PICKER_SELECTOR) !== null;
    };

    const onMouseUp = (event: MouseEvent) => {
      if (event.button !== 0 || ignoreMouseUntilNextMouseDown) {
        return;
      }

      resolveRelease({
        target: event.target,
        clientX: event.clientX,
        clientY: event.clientY,
        pageX: event.pageX,
        pageY: event.pageY,
      });
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        isMultiTouch = true;
        return;
      }

      const touch = event.changedTouches[0];

      if (!touch) {
        return;
      }

      didPressStartOnOpenPicker = document.querySelector(OPEN_PLACEMENT_PICKER_SELECTOR) !== null;
      activeTouchId = touch.identifier;
      isMultiTouch = false;
      touchStart = { x: touch.clientX, y: touch.clientY };
    };

    const onTouchCancel = () => {
      activeTouchId = null;
      isMultiTouch = false;
    };

    const onTouchEnd = (event: TouchEvent) => {
      ignoreMouseUntilNextMouseDown = true;

      const touch = Array.from(event.changedTouches).find((item) => item.identifier === activeTouchId);

      if (!touch) {
        return;
      }

      activeTouchId = null;

      const distance = Math.hypot(touch.clientX - touchStart.x, touch.clientY - touchStart.y);

      // A touch which moved was dragging an existing item or scrolling, and multi-touch is a pinch.
      if (isMultiTouch || distance > TOUCH_TAP_SLOP_PX) {
        return;
      }

      resolveRelease({
        target: event.target,
        clientX: touch.clientX,
        clientY: touch.clientY,
        pageX: touch.pageX,
        pageY: touch.pageY,
      });
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchCancel);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('touchstart', onTouchStart, true);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, []);
};
