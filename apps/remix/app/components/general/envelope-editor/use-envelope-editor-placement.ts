import { useDocumentElement } from '@documenso/lib/client-only/hooks/use-document-element';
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

const PLACEMENT_KEEP_SELECTOR = `[data-placement-keep], ${PDF_VIEWER_TOOLBAR_SELECTOR}`;

const OPEN_PLACEMENT_PICKER_SELECTOR = '[data-placement-picker][data-state="open"]';

const TOUCH_TAP_SLOP_PX = 10;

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
  onPlace: ($page: Element, event: PointerEvent) => void;
  onCancel: () => void;
};

/**
 * Resolves the release of the primary pointer while an item waits to be placed: on the PDF it
 * places the item, on a `data-placement-keep` control it does nothing, anywhere else it cancels.
 *
 * Uses `pointerup` instead of `mouseup` because Konva cancels `touchstart` on its shapes, which
 * suppresses mouse events (and on iOS Safari `touchstart` can fire before `pointerdown`).
 * Keep-zones are matched on the event target rather than calling `stopPropagation`, because the
 * canvas finishes its own drags and marquees from `mouseup` on `window`.
 */
export const useEnvelopeEditorPlacement = ({ onPlace, onCancel }: UseEnvelopeEditorPlacementOptions) => {
  const { getPage } = useDocumentElement();

  const latest = useLatestRef({ onPlace, onCancel, getPage });

  useEffect(() => {
    let didPressStartOnOpenPicker = false;
    let activeTouchPointerId: number | null = null;
    let isMultiTouch = false;
    let touchStart = { x: 0, y: 0 };

    // A press which starts while a `data-placement-picker` popover is open only dismisses it.
    // Radix closes the popover on `pointerdown` for a mouse but on `click` for touch, so whether
    // it was open has to be read when the press starts.
    const onPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        if (event.isPrimary) {
          didPressStartOnOpenPicker = document.querySelector(OPEN_PLACEMENT_PICKER_SELECTOR) !== null;
          activeTouchPointerId = event.pointerId;
          isMultiTouch = false;
          touchStart = { x: event.clientX, y: event.clientY };
        } else {
          isMultiTouch = true;
        }

        return;
      }

      didPressStartOnOpenPicker = document.querySelector(OPEN_PLACEMENT_PICKER_SELECTOR) !== null;
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (event.pointerType === 'touch' && event.pointerId === activeTouchPointerId) {
        activeTouchPointerId = null;
        isMultiTouch = false;
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') {
        const isPrimaryTouch = event.isPrimary && event.pointerId === activeTouchPointerId;
        const distance = Math.hypot(event.clientX - touchStart.x, event.clientY - touchStart.y);

        if (isPrimaryTouch) {
          activeTouchPointerId = null;
        }

        // A touch which moved was dragging an existing item or scrolling, and multi-touch is a pinch.
        if (!isPrimaryTouch || isMultiTouch || distance > TOUCH_TAP_SLOP_PX) {
          return;
        }
      }

      if (event.button !== 0 || didPressStartOnOpenPicker) {
        return;
      }

      const $target = event.target instanceof Element ? event.target : null;

      if ($target?.closest(PLACEMENT_KEEP_SELECTOR)) {
        return;
      }

      const $page = $target?.closest(PDF_VIEWER_CONTENT_SELECTOR)
        ? latest.current.getPage(event, PDF_VIEWER_PAGE_SELECTOR)
        : null;

      if (!$page) {
        latest.current.onCancel();
        return;
      }

      latest.current.onPlace($page, event);
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, []);
};
