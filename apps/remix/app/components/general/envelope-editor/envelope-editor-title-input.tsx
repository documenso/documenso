import { ZDocumentTitleSchema } from '@documenso/trpc/server/document-router/schema';
import { cn } from '@documenso/ui/lib/utils';
import { Tooltip, TooltipContent, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useEffect, useRef, useState } from 'react';

const MIN_INPUT_WIDTH = 100;
const INPUT_WIDTH_PADDING = 16;

export type EnvelopeItemTitleInputProps = {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  dataTestId?: string;
};

export const EnvelopeItemTitleInput = ({
  value,
  onChange,
  className,
  placeholder,
  disabled,
  dataTestId,
}: EnvelopeItemTitleInputProps) => {
  const [envelopeItemTitle, setEnvelopeItemTitle] = useState(value);
  const [isError, setIsError] = useState(false);
  const [isTooltipOpen, setIsTooltipOpen] = useState(false);

  const [inputWidth, setInputWidth] = useState(200);
  const inputRef = useRef<HTMLInputElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (measureRef.current) {
      const width = measureRef.current.offsetWidth;
      const nextInputWidth = Math.max(width + INPUT_WIDTH_PADDING, MIN_INPUT_WIDTH);

      setInputWidth(nextInputWidth);
    }
  }, [envelopeItemTitle]);

  const handleTitleChange = (title: string) => {
    if (title === '') {
      setIsError(true);
    }

    setEnvelopeItemTitle(title);

    const parsedTitle = ZDocumentTitleSchema.safeParse(title);

    if (!parsedTitle.success) {
      setIsError(true);
      return;
    }

    setIsError(false);

    onChange(parsedTitle.data);
  };

  return (
    <Tooltip
      open={isTooltipOpen}
      onOpenChange={(open) => {
        const inputEl = inputRef.current;
        const isTruncated = inputEl ? inputEl.scrollWidth > inputEl.clientWidth : false;

        setIsTooltipOpen(open && isTruncated && document.activeElement !== inputEl);
      }}
    >
      <TooltipTrigger asChild>
        <div className="relative min-w-0 max-w-full shrink">
          {/* Hidden span to measure text width; inner wrapper prevents horizontal page overflow */}
          <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            <span
              ref={measureRef}
              className="absolute top-0 left-0 whitespace-nowrap font-medium text-gray-600 text-sm opacity-0"
              style={{ font: 'inherit' }}
            >
              {envelopeItemTitle || placeholder}
            </span>
          </span>
          <input
            data-testid={dataTestId}
            data-1p-ignore
            autoComplete="off"
            ref={inputRef}
            type="text"
            value={envelopeItemTitle}
            onChange={(e) => handleTitleChange(e.target.value)}
            onFocus={() => setIsTooltipOpen(false)}
            disabled={disabled}
            style={{ width: `${inputWidth}px`, maxWidth: '100%' }}
            className={cn(
              'max-w-full truncate rounded-sm border-0 bg-transparent p-1 font-medium text-foreground text-sm outline-none hover:outline hover:outline-1 hover:outline-muted-foreground focus:text-clip focus:outline focus:outline-1 focus:outline-muted-foreground',
              className,
              {
                'outline-red-500': isError,
              },
            )}
            placeholder={placeholder}
          />
        </div>
      </TooltipTrigger>
      {envelopeItemTitle && (
        <TooltipContent side="bottom" align="start" className="max-w-xs [overflow-wrap:anywhere]">
          {envelopeItemTitle}
        </TooltipContent>
      )}
    </Tooltip>
  );
};
