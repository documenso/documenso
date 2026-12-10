import { useDocumentElement } from '@documenso/lib/client-only/hooks/use-document-element';
import { useLatestRef } from '@documenso/lib/client-only/hooks/use-latest-ref';
import {
  PDF_VIEWER_CONTENT_SELECTOR,
  PDF_VIEWER_PAGE_SELECTOR,
  PDF_VIEWER_TOOLBAR_SELECTOR,
} from '@documenso/lib/constants/pdf-viewer';
import { useEffect } from 'react';

const PLACEMENT_KEEP_SELECTOR = `[data-placement-keep], ${PDF_VIEWER_TOOLBAR_SELECTOR}`;

const OPEN_PLACEMENT_PICKER_SELECTOR = '[data-placement-picker][data-state="open"]';

type UseEnvelopeEditorPlacementOptions = {
  onPlace: ($page: Element, event: MouseEvent) => void;
  onCancel: () => void;
};

/**
 * Resolves the release of the primary button while an item waits to be placed: on the PDF it
 * places the item, on a `data-placement-keep` control it does nothing, anywhere else it cancels.
 *
 * Those controls are told apart by the event target instead of stopping the event, because the
 * canvas finishes its own drags and marquees from the same `mouseup` on `window`.
 */
export const useEnvelopeEditorPlacement = ({ onPlace, onCancel }: UseEnvelopeEditorPlacementOptions) => {
  const { getPage } = useDocumentElement();

  const latest = useLatestRef({ onPlace, onCancel, getPage });

  useEffect(() => {
    let didPressStartOnOpenPicker = false;

    // A press which starts while a `data-placement-picker` popover is open only dismisses it.
    // Radix closes the popover on `pointerdown` for a mouse but on `click` for touch, so whether
    // it was open has to be read when the press starts.
    const onPointerDown = () => {
      didPressStartOnOpenPicker = document.querySelector(OPEN_PLACEMENT_PICKER_SELECTOR) !== null;
    };

    const onMouseUp = (event: MouseEvent) => {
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
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, []);
};
