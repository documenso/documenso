import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Trans, useLingui } from '@lingui/react/macro';
import { type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { EnvelopeRecipientSelector } from './envelope-recipient-selector';

type EnvelopeEditorMobileDocumentRowProps = {
  children: ReactNode;
  placementLabel: string | null;
  showPlacementRecipient: boolean;
  onCancel: () => void;
  cancelRef: RefObject<HTMLButtonElement | null>;
};

export const EnvelopeEditorMobileDocumentRow = ({
  children,
  placementLabel,
  showPlacementRecipient,
  onCancel,
  cancelRef,
}: EnvelopeEditorMobileDocumentRowProps) => {
  const { t } = useLingui();
  const { envelope, editorFields } = useCurrentEnvelopeEditor();
  const [isRecipientSelectorOpen, setIsRecipientSelectorOpen] = useState(false);
  const cleanupDismissSuppressionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!isRecipientSelectorOpen) {
      return;
    }

    // Radix defers touch outside-dismissal until `click` (after `mouseup`), so
    // swallow canvas `mouseup` events while the recipient popover is open.
    const stopMouseUp = (event: MouseEvent) => {
      event.stopPropagation();
    };

    window.addEventListener('mouseup', stopMouseUp, true);

    return () => {
      window.removeEventListener('mouseup', stopMouseUp, true);
    };
  }, [isRecipientSelectorOpen]);

  useEffect(() => {
    if (!showPlacementRecipient) {
      setIsRecipientSelectorOpen(false);
    }
  }, [showPlacementRecipient]);

  useEffect(() => {
    return () => {
      cleanupDismissSuppressionRef.current?.();
    };
  }, []);

  // Mouse clicks outside the popover close it during `pointerdown`, before the
  // accompanying `mouseup` reaches the placement listener.
  const handleRecipientPointerDownOutside = (event: CustomEvent<{ originalEvent: PointerEvent }>) => {
    if (event.detail.originalEvent.pointerType === 'touch') {
      return;
    }

    cleanupDismissSuppressionRef.current?.();

    const cleanup = () => {
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('pointerdown', cleanup, true);

      if (cleanupDismissSuppressionRef.current === cleanup) {
        cleanupDismissSuppressionRef.current = null;
      }
    };

    const onMouseUp = (mouseUpEvent: MouseEvent) => {
      mouseUpEvent.stopPropagation();
      cleanup();
    };

    cleanupDismissSuppressionRef.current = cleanup;
    window.addEventListener('mouseup', onMouseUp, true);
    window.addEventListener('pointerdown', cleanup, true);
  };

  return (
    <fieldset
      aria-label={t`Documents`}
      onMouseUp={(event) => event.stopPropagation()}
      className="mx-2 mt-3 grid min-h-[60px] min-w-0 shrink-0 md:hidden"
    >
      <div
        className={cn(
          'col-start-1 row-start-1 grid min-w-0 grid-cols-1 gap-0.5 self-center',
          placementLabel && 'invisible',
        )}
      >
        {children}
      </div>
      {placementLabel && (
        <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-green-900 dark:border-green-400/30 dark:bg-green-400/10 dark:text-green-400">
          <div className="min-w-0 flex-1">
            <div role="status" className="font-medium text-sm leading-tight">
              <Trans>Tap the page to place “{placementLabel}”</Trans>
            </div>
            {showPlacementRecipient && (
              <EnvelopeRecipientSelector
                selectedRecipient={editorFields.selectedRecipient}
                onSelectedRecipientChange={(recipient) => editorFields.setSelectedRecipient(recipient.id)}
                recipients={envelope.recipients}
                fields={envelope.fields}
                onOpenChange={setIsRecipientSelectorOpen}
                onPointerDownOutside={handleRecipientPointerDownOutside}
                className="mt-0.5 h-6 max-w-full gap-1 border-0 bg-transparent p-0 text-xs shadow-none hover:bg-transparent [&_svg]:ml-0 [&_svg]:size-3"
              />
            )}
          </div>
          <Button
            type="button"
            ref={cancelRef}
            onClick={onCancel}
            variant="ghost"
            size="sm"
            className="h-10 shrink-0 px-3 text-foreground"
          >
            <Trans>Cancel</Trans>
          </Button>
        </div>
      )}
    </fieldset>
  );
};
