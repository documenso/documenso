import { useLingui } from '@lingui/react/macro';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clamp, once } from 'remeda';

import { cn } from '../../lib/utils';

const MAX_FONT_SIZE = 72;

// Names that still overflow at this size scroll instead of shrinking further, to keep them legible.
const MIN_FONT_SIZE = 24;

type InputLayout = {
  availableWidth: number;
  font: string;
};

export type SignaturePadTypeProps = {
  className?: string;
  value: string;
  defaultValue?: string;
  onChange: (_value: string) => void;
};

export const SignaturePadType = ({ className, value, defaultValue, onChange }: SignaturePadTypeProps) => {
  const { t } = useLingui();

  const $input = useRef<HTMLInputElement>(null);
  const $isDirty = useRef(false);

  const [layout, setLayout] = useState<InputLayout | null>(null);

  useEffect(() => {
    if (!$isDirty.current && !value && defaultValue) {
      $isDirty.current = true;
      onChange(defaultValue);
    }
  }, [defaultValue, value, onChange]);

  useLayoutEffect(() => {
    const input = $input.current;

    if (!input) {
      return;
    }

    let isMounted = true;

    const readLayout = (): InputLayout => {
      const style = getComputedStyle(input);

      return {
        availableWidth: input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        font: getMeasurementFont(style),
      };
    };

    const initialLayout = readLayout();
    setLayout(initialLayout);

    const resizeObserver = new ResizeObserver(() => {
      const next = readLayout();

      setLayout((prev) =>
        prev && prev.availableWidth === next.availableWidth && prev.font === next.font ? prev : next,
      );
    });

    resizeObserver.observe(input);

    // Text measured before the signature font has loaded uses the fallback font's metrics.
    void document.fonts?.load(initialLayout.font).then(
      () => {
        if (isMounted) {
          setLayout(readLayout());
        }
      },
      () => {},
    );

    return () => {
      isMounted = false;
      resizeObserver.disconnect();
    };
  }, []);

  const fontSize = layout ? getFittedFontSize(value, layout.availableWidth, layout.font) : MAX_FONT_SIZE;

  return (
    <input
      ref={$input}
      data-testid="signature-pad-type-input"
      placeholder={t`Type your signature`}
      className={cn(
        'h-full w-full bg-transparent px-4 text-center font-signature text-foreground leading-none placeholder:text-4xl focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
        className,
      )}
      style={{ fontSize }}
      value={value}
      onChange={(event) => {
        onChange(event.target.value.trimStart());
        $isDirty.current = true;
      }}
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
    />
  );
};

const getMeasurementContext = once(() => {
  const context = document.createElement('canvas').getContext('2d');

  if (context) {
    // Chromium's canvas skips kerning across spaces by default, which would measure
    // multi-word names a few pixels off what the input renders.
    context.fontKerning = 'normal';
  }

  return context;
});

// Leaves out font-stretch: its computed value ("100%") is invalid in the font shorthand and voids the whole string.
const getMeasurementFont = ({ fontStyle, fontWeight, fontFamily }: CSSStyleDeclaration) =>
  `${fontStyle} ${fontWeight} ${MAX_FONT_SIZE}px ${fontFamily}`;

const getFittedFontSize = (text: string, availableWidth: number, font: string) => {
  if (!text || !(availableWidth > 0)) {
    return MAX_FONT_SIZE;
  }

  const context = getMeasurementContext();

  if (!context) {
    return MAX_FONT_SIZE;
  }

  context.font = font;

  const { width, actualBoundingBoxLeft, actualBoundingBoxRight } = context.measureText(text);

  // Script glyphs can draw past their advance width, and the input centres text by that width,
  // so the larger overhang has to fit on both sides or the first/last letter gets clipped.
  const overhang = Math.max(0, actualBoundingBoxLeft, actualBoundingBoxRight - width);
  const totalWidth = width + overhang * 2;

  if (!(totalWidth > 0)) {
    return MAX_FONT_SIZE;
  }

  const fittedFontSize = Math.floor((MAX_FONT_SIZE * availableWidth) / totalWidth);

  return clamp(fittedFontSize, { min: MIN_FONT_SIZE, max: MAX_FONT_SIZE });
};
