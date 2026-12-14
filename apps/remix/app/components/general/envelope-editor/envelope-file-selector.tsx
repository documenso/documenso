import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { cn } from '@documenso/ui/lib/utils';
import { ScrollArea, ScrollBar } from '@documenso/ui/primitives/scroll-area';
import { Plural } from '@lingui/react/macro';
import { useMemo } from 'react';

type EnvelopeItemSelectorProps = {
  number: number;
  primaryText: React.ReactNode;
  secondaryText: React.ReactNode;
  isSelected: boolean;
  buttonProps: React.ButtonHTMLAttributes<HTMLButtonElement>;
  actionSlot?: React.ReactNode;
};

export const EnvelopeItemSelector = ({
  number,
  primaryText,
  secondaryText,
  isSelected,
  buttonProps,
  actionSlot,
}: EnvelopeItemSelectorProps) => {
  return (
    <button
      title={typeof primaryText === 'string' ? primaryText : undefined}
      className={`group flex h-fit max-w-72 flex-shrink-0 cursor-pointer items-center space-x-3 rounded-lg border px-4 py-3 transition-colors ${
        isSelected
          ? 'border-green-200 bg-green-50 text-green-900 dark:border-green-400/30 dark:bg-green-400/10 dark:text-green-400'
          : 'border-border bg-muted/50 hover:bg-muted/70'
      }`}
      {...buttonProps}
    >
      <div
        className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full font-medium text-xs ${
          isSelected ? 'bg-green-100 text-green-600' : 'bg-gray-200 text-gray-600'
        }`}
      >
        {number}
      </div>
      <div className="min-w-0 text-left">
        <div className="truncate font-medium text-sm">{primaryText}</div>
        <div className="text-gray-500 text-xs">{secondaryText}</div>
      </div>
      {actionSlot ?? (
        <div
          className={cn('h-2 w-2 flex-shrink-0 rounded-full', {
            'bg-green-500': isSelected,
          })}
        />
      )}
    </button>
  );
};

type EnvelopeRendererFileSelectorProps = {
  fields: { envelopeItemId: string }[];
  className?: string;
  secondaryOverride?: React.ReactNode;
  renderItemAction?: (item: { id: string; title: string }) => React.ReactNode;
};

export const EnvelopeRendererFileSelector = ({
  fields,
  className,
  secondaryOverride,
  renderItemAction,
}: EnvelopeRendererFileSelectorProps) => {
  const { envelopeItems, currentEnvelopeItem, setCurrentEnvelopeItem } = useCurrentEnvelopeRender();

  const showFieldCounts = secondaryOverride == null;
  const fieldCounts = useMemo(() => {
    const counts = new Map<string, number>();

    if (showFieldCounts) {
      for (const { envelopeItemId } of fields) {
        counts.set(envelopeItemId, (counts.get(envelopeItemId) ?? 0) + 1);
      }
    }

    return counts;
  }, [fields, showFieldCounts]);

  return (
    <ScrollArea className={cn('h-fit w-full flex-shrink-0 px-4 pt-4 pb-1.5', className)}>
      <div className="flex w-max space-x-2 pb-2.5">
        {envelopeItems.map((doc, i) => (
          <EnvelopeItemSelector
            key={doc.id}
            number={i + 1}
            primaryText={doc.title}
            secondaryText={
              secondaryOverride ?? <Plural one="1 Field" other="# Fields" value={fieldCounts.get(doc.id) ?? 0} />
            }
            isSelected={currentEnvelopeItem?.id === doc.id}
            buttonProps={{
              onClick: () => setCurrentEnvelopeItem(doc.id),
            }}
            actionSlot={renderItemAction?.(doc)}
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
