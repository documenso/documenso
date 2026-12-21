import { unsafe_useEffectOnce } from '@documenso/lib/client-only/hooks/use-effect-once';
import { SIGNATURE_CANVAS_DPI } from '@documenso/lib/constants/signatures';

import { Trans, useLingui } from '@lingui/react/macro';
import { Undo2 } from 'lucide-react';
import type { StrokeOptions } from 'perfect-freehand';
import { getStroke } from 'perfect-freehand';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '../../lib/utils';
import { checkSignatureValidity, getSvgPathFromStroke } from './helper';
import { Point } from './point';
import { SignaturePadColorPicker } from './signature-pad-color-picker';

type PadPointerEvent = ReactPointerEvent<HTMLCanvasElement>;

export type SignaturePadDrawProps = {
  className?: string;
  value: string;
  onChange: (_signatureDataUrl: string) => void;
};

export const SignaturePadDraw = ({ className, value, onChange, ...props }: SignaturePadDrawProps) => {
  const { t } = useLingui();

  const $el = useRef<HTMLCanvasElement>(null);

  const $imageData = useRef<ImageData | null>(null);
  const $fileInput = useRef<HTMLInputElement>(null);
  const $activePointerId = useRef<number | null>(null);
  const $currentLine = useRef<Point[]>([]);

  const [isPressed, setIsPressed] = useState(false);
  const [lines, setLines] = useState<Point[][]>([]);
  const [isSignatureValid, setIsSignatureValid] = useState<boolean | null>(null);

  const [selectedColor, setSelectedColor] = useState('black');

  const perfectFreehandOptions = useMemo(() => {
    const size = $el.current ? Math.min($el.current.height, $el.current.width) * 0.03 : 10;

    return {
      size,
      thinning: 0.25,
      streamline: 0.5,
      smoothing: 0.5,
      end: {
        taper: size * 2,
      },
    } satisfies StrokeOptions;
  }, []);

  const startLine = (event: PadPointerEvent) => {
    if (event.cancelable) {
      event.preventDefault();
    }

    $currentLine.current = [Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current)];
    setIsPressed(true);
  };

  const onPointerDown = (event: PadPointerEvent) => {
    // A pen and a finger can both be primary pointers at the same time.
    if ($currentLine.current.length > 0 || !event.isPrimary || event.button !== 0) {
      return;
    }

    $activePointerId.current = event.pointerId;
    startLine(event);
  };

  const onPointerEnter = (event: PadPointerEvent) => {
    if (event.pointerId !== $activePointerId.current || $currentLine.current.length > 0) {
      return;
    }

    if ((event.buttons & 1) === 1) {
      startLine(event);
    } else {
      $activePointerId.current = null;
    }
  };

  const onPointerMove = (event: PadPointerEvent) => {
    const currentLine = $currentLine.current;

    if (event.pointerId !== $activePointerId.current || currentLine.length === 0) {
      return;
    }

    if (event.pointerType !== 'touch' && (event.buttons & 1) === 0) {
      onPointerEnd(event);
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const point = Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current);
    const lastPoint = currentLine[currentLine.length - 1];

    if (lastPoint && point.distanceTo(lastPoint) > 5) {
      currentLine.push(point);

      if ($el.current) {
        const ctx = $el.current.getContext('2d');

        if (ctx) {
          ctx.restore();
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = selectedColor;

          lines.forEach((line) => {
            const pathData = new Path2D(getSvgPathFromStroke(getStroke(line, perfectFreehandOptions)));

            ctx.fill(pathData);
          });

          const pathData = new Path2D(getSvgPathFromStroke(getStroke(currentLine, perfectFreehandOptions)));
          ctx.fill(pathData);
        }
      }
    }
  };

  const onPointerEnd = (event: PadPointerEvent) => {
    if (event.pointerId !== $activePointerId.current) {
      return;
    }

    // Leaving finishes this segment, but the same press can resume when it re-enters.
    if (event.type !== 'pointerleave') {
      $activePointerId.current = null;
    }

    const currentLine = $currentLine.current;

    if (currentLine.length === 0) {
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    $currentLine.current = [];
    setIsPressed(false);

    if (event.type === 'pointerup' || event.type === 'pointerleave') {
      currentLine.push(Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current));
    } else if (currentLine.length < 2) {
      return;
    }

    const newLines = [...lines, currentLine];
    setLines(newLines);

    if ($el.current) {
      const ctx = $el.current.getContext('2d');

      if (ctx) {
        ctx.restore();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = selectedColor;

        newLines.forEach((line) => {
          const pathData = new Path2D(getSvgPathFromStroke(getStroke(line, perfectFreehandOptions)));
          ctx.fill(pathData);
        });

        const isValidSignature = checkSignatureValidity($el);

        setIsSignatureValid(isValidSignature);

        if (isValidSignature) {
          onChange?.($el.current.toDataURL());
        }
        ctx.save();
      }
    }
  };

  const onClearClick = () => {
    if ($el.current) {
      const ctx = $el.current.getContext('2d');

      ctx?.clearRect(0, 0, $el.current.width, $el.current.height);
      $imageData.current = null;
    }

    if ($fileInput.current) {
      $fileInput.current.value = '';
    }

    onChange('');

    $activePointerId.current = null;
    $currentLine.current = [];
    setLines([]);
    setIsPressed(false);
    setIsSignatureValid(null);
  };

  const onUndoClick = () => {
    if (lines.length === 0 || !$el.current) {
      return;
    }

    const newLines = lines.slice(0, -1);
    setLines(newLines);

    // Clear and redraw the canvas
    const ctx = $el.current.getContext('2d');
    const { width, height } = $el.current;
    ctx?.clearRect(0, 0, width, height);

    if ($imageData.current) {
      ctx?.putImageData($imageData.current, 0, 0);
    }

    newLines.forEach((line) => {
      const pathData = new Path2D(getSvgPathFromStroke(getStroke(line, perfectFreehandOptions)));
      ctx?.fill(pathData);
    });

    const isValidSignature = checkSignatureValidity($el);
    const isEmptySignature = newLines.length === 0 && !$imageData.current;

    setIsSignatureValid(isEmptySignature ? null : isValidSignature);
    onChange(isValidSignature ? $el.current.toDataURL() : '');
  };

  useEffect(() => {
    const resetActivePointer = () => {
      if ($activePointerId.current === null) {
        return;
      }

      $activePointerId.current = null;
      $currentLine.current = [];
      setIsPressed(false);
    };

    // Releasing outside the pad never reaches the canvas.
    const onWindowPointerEnd = (event: PointerEvent) => {
      if (event.pointerId === $activePointerId.current) {
        resetActivePointer();
      }
    };

    window.addEventListener('pointerup', onWindowPointerEnd);
    window.addEventListener('pointercancel', onWindowPointerEnd);
    window.addEventListener('blur', resetActivePointer);

    return () => {
      window.removeEventListener('pointerup', onWindowPointerEnd);
      window.removeEventListener('pointercancel', onWindowPointerEnd);
      window.removeEventListener('blur', resetActivePointer);
    };
  }, []);

  unsafe_useEffectOnce(() => {
    if ($el.current) {
      $el.current.width = $el.current.clientWidth * SIGNATURE_CANVAS_DPI;
      $el.current.height = $el.current.clientHeight * SIGNATURE_CANVAS_DPI;
    }

    if ($el.current && value) {
      const ctx = $el.current.getContext('2d');

      const { width, height } = $el.current;

      const img = new Image();

      img.onload = () => {
        ctx?.drawImage(img, 0, 0, Math.min(width, img.width), Math.min(height, img.height));

        const defaultImageData = ctx?.getImageData(0, 0, width, height) || null;

        $imageData.current = defaultImageData;
      };

      img.src = value;
    }
  });

  return (
    <div className={cn('h-full w-full', className)}>
      <canvas
        data-testid="signature-pad-draw"
        ref={$el}
        className={cn('h-full w-full', {
          'dark:hue-rotate-180 dark:invert': selectedColor === 'black',
        })}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerEnd}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        {...props}
      />

      <SignaturePadColorPicker
        className={cn('transition-opacity duration-100', {
          'pointer-events-none opacity-0': isPressed,
        })}
        selectedColor={selectedColor}
        setSelectedColor={setSelectedColor}
      />

      <div
        className={cn('absolute right-3 bottom-3 flex gap-2 transition-opacity duration-100', {
          'pointer-events-none opacity-0': isPressed,
        })}
      >
        <button
          type="button"
          className="rounded-full p-0 text-[0.688rem] text-muted-foreground/60 ring-offset-background hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onClearClick()}
        >
          <Trans>Clear Signature</Trans>
        </button>
      </div>

      <div
        className={cn('absolute bottom-4 left-4 flex items-center gap-2 transition-opacity duration-100', {
          'pointer-events-none opacity-0': isPressed,
        })}
      >
        {lines.length > 0 && (
          <button
            type="button"
            title={t`Undo`}
            className="rounded-full p-0 text-[0.688rem] text-muted-foreground/60 ring-offset-background hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={onUndoClick}
          >
            <Undo2 className="h-4 w-4" />
            <span className="sr-only">
              <Trans>Undo</Trans>
            </span>
          </button>
        )}

        {isSignatureValid === false && (
          <span className="text-destructive text-xs">
            <Trans>Signature is too small</Trans>
          </span>
        )}
      </div>
    </div>
  );
};
