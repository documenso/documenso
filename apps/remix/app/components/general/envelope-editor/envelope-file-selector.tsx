import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { cn } from '@documenso/ui/lib/utils';
import { ScrollArea, ScrollBar } from '@documenso/ui/primitives/scroll-area';
import { Plural } from '@lingui/react/macro';
import { useLayoutEffect, useRef } from 'react';

type EnvelopeItemSelectorProps = {
  number: number;
  primaryText: React.ReactNode;
  secondaryText: React.ReactNode;
  isSelected: boolean;
  buttonProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  actionSlot?: React.ReactNode;
  selectedItemAction?: React.ReactNode;
  compact?: boolean;
};

export const EnvelopeItemSelector = ({
  number,
  primaryText,
  secondaryText,
  isSelected,
  buttonProps,
  actionSlot,
  selectedItemAction,
  compact,
}: EnvelopeItemSelectorProps) => {
  const cardRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!compact || !isSelected || !card) {
      return;
    }

    const viewport = card.closest('[data-radix-scroll-area-viewport]');
    if (!viewport) {
      return;
    }

    // Confine scrolling to the strip so selecting a PDF cannot move an embedding page.
    const revealCard = () => {
      const bounds = card.getBoundingClientRect();
      const visible = viewport.getBoundingClientRect();
      if (bounds.left < visible.left) {
        viewport.scrollBy({ left: bounds.left - visible.left });
      } else if (bounds.right > visible.right) {
        viewport.scrollBy({ left: bounds.right - visible.right });
      }
    };

    revealCard();
    const observer = new ResizeObserver(revealCard);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [compact, isSelected]);

  return (
    <div
      ref={cardRef}
      className={cn(
        'group flex h-fit max-w-72 shrink-0 rounded-lg border transition-colors',
        compact && 'max-w-[calc(100cqw-1.5rem)] only:w-[100cqw] only:max-w-[100cqw]',
        isSelected
          ? 'border-green-200 bg-green-50 text-green-900 dark:border-green-400/30 dark:bg-green-400/10 dark:text-green-400'
          : 'border-border bg-muted/50 hover:bg-muted/70',
      )}
    >
      <button
        type="button"
        title={typeof primaryText === 'string' ? primaryText : undefined}
        aria-pressed={isSelected}
        className={cn(
          'flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[inherit] px-4 py-3 text-left',
          compact && 'gap-2 px-2.5 py-2',
          Boolean(actionSlot || selectedItemAction) && 'pr-0',
        )}
        {...buttonProps}
      >
        <span
          className={cn(
            'grid size-6 shrink-0 place-items-center rounded-full font-medium text-xs',
            isSelected ? 'bg-green-100 text-green-600' : 'bg-gray-200 text-gray-600',
          )}
        >
          {number}
        </span>
        <span className="min-w-0">
          <span className="block truncate font-medium text-sm">{primaryText}</span>
          <span className="block text-gray-500 text-xs">{secondaryText}</span>
        </span>
        {!actionSlot && <span className={cn('size-2 shrink-0 rounded-full', isSelected && 'bg-green-500')} />}
      </button>
      {actionSlot}
      {selectedItemAction}
    </div>
  );
};

type EnvelopeRendererFileSelectorProps = {
  fields: { envelopeItemId: string }[];
  className?: string;
  compact?: boolean;
  secondaryOverride?: React.ReactNode;
  selectedItemAction?: React.ReactNode;
  renderItemAction?: (item: { id: string; title: string }) => React.ReactNode;
};

export const EnvelopeRendererFileSelector = ({
  fields,
  className,
  compact = false,
  secondaryOverride,
  selectedItemAction,
  renderItemAction,
}: EnvelopeRendererFileSelectorProps) => {
  const { envelopeItems, currentEnvelopeItem, setCurrentEnvelopeItem } = useCurrentEnvelopeRender();

  return (
    <ScrollArea className={cn('h-fit w-full shrink-0 px-4 pt-4 pb-1.5', compact && '@container p-0', className)}>
      <div className={cn('flex w-max gap-2 pb-2.5', compact && 'pt-1')}>
        {envelopeItems.map((doc, i) => (
          <EnvelopeItemSelector
            key={doc.id}
            number={i + 1}
            compact={compact}
            primaryText={doc.title}
            secondaryText={
              secondaryOverride ?? (
                <Plural
                  one="1 Field"
                  other="# Fields"
                  value={fields.filter((field) => field.envelopeItemId === doc.id).length}
                />
              )
            }
            isSelected={currentEnvelopeItem?.id === doc.id}
            buttonProps={{
              onClick: () => setCurrentEnvelopeItem(doc.id),
            }}
            actionSlot={renderItemAction?.(doc)}
            selectedItemAction={currentEnvelopeItem?.id === doc.id ? selectedItemAction : undefined}
          />
        ))}
      </div>
      <ScrollBar
        orientation="horizontal"
        className="h-2 [&>div]:bg-muted-foreground/35 hover:[&>div]:bg-muted-foreground/55"
      />
    </ScrollArea>
  );
};
