import { unsafe_useEffectOnce } from '@documenso/lib/client-only/hooks/use-effect-once';
import { SIGNATURE_CANVAS_DPI } from '@documenso/lib/constants/signatures';

import { Trans, useLingui } from '@lingui/react/macro';
import { Undo2 } from 'lucide-react';
import type { StrokeOptions } from 'perfect-freehand';
import { getStroke } from 'perfect-freehand';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import { cn } from '../../lib/utils';
import { checkSignatureValidity, getSvgPathFromStroke } from './helper';
import { Point } from './point';
import { SignaturePadColorPicker } from './signature-pad-color-picker';

type PadPointerEvent = ReactPointerEvent<HTMLCanvasElement>;

type ActiveStroke = {
  pointerId: number;
  pointerType: string;
  points: Point[];
};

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
  const $activeStroke = useRef<ActiveStroke | null>(null);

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

    $activeStroke.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      points: [Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current)],
    };
    setIsPressed(true);
  };

  const onPointerDown = (event: PadPointerEvent) => {
    if (!event.isPrimary || event.button !== 0) {
      return;
    }

    // A resting palm can be the primary touch before the pen makes contact.
    const active = $activeStroke.current;
    const canReplaceTouch =
      event.pointerType === 'pen' && active?.pointerType === 'touch' && active.points.length === 1;

    if (active?.points.length && !canReplaceTouch) {
      return;
    }

    startLine(event);
  };

  const onPointerEnter = (event: PadPointerEvent) => {
    const active = $activeStroke.current;

    if (event.pointerId !== active?.pointerId || active.points.length > 0) {
      return;
    }

    if ((event.buttons & 1) === 1) {
      startLine(event);
    } else {
      $activeStroke.current = null;
    }
  };

  const drawLine = (points: Point[]) => {
    const ctx = $el.current?.getContext('2d');

    if (!ctx) {
      return;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = selectedColor;

    const fill = (line: Point[]) => {
      ctx.fill(new Path2D(getSvgPathFromStroke(getStroke(line, perfectFreehandOptions))));
    };

    lines.forEach(fill);
    fill(points);
  };

  const onPointerMove = (event: PadPointerEvent) => {
    const active = $activeStroke.current;

    if (event.pointerId !== active?.pointerId || active.points.length === 0) {
      return;
    }

    if (event.pointerType !== 'touch' && (event.buttons & 1) === 0) {
      finishStroke();
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const point = Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current);
    const lastPoint = active.points[active.points.length - 1];

    if (point.distanceTo(lastPoint) > 5) {
      active.points.push(point);
      drawLine(active.points);
    }
  };

  const finishStroke = (event?: PadPointerEvent) => {
    const active = $activeStroke.current;

    if (!active || (event && event.pointerId !== active.pointerId)) {
      return;
    }

    const { points } = active;

    // Leaving finishes this segment, but the same press can resume when it re-enters.
    $activeStroke.current = event?.type === 'pointerleave' ? { ...active, points: [] } : null;

    if (points.length === 0) {
      return;
    }

    if (event?.cancelable) {
      event.preventDefault();
    }

    setIsPressed(false);

    if (event?.type === 'pointerup' || event?.type === 'pointerleave') {
      points.push(Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current));
      drawLine(points);
    }

    if (points.length < 2 || !$el.current) {
      return;
    }

    setLines((previous) => [...previous, points]);
    const isValid = checkSignatureValidity($el);
    setIsSignatureValid(isValid);
    onChange(isValid ? $el.current.toDataURL() : '');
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

    $activeStroke.current = null;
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

  const onWindowEnd = useEffectEvent((event: PointerEvent | FocusEvent) => {
    if ('pointerId' in event && event.pointerId !== $activeStroke.current?.pointerId) {
      return;
    }

    // A blur or release outside the pad has no reliable final point. Save the ink already drawn.
    finishStroke();
  });

  useEffect(() => {
    window.addEventListener('pointerup', onWindowEnd);
    window.addEventListener('pointercancel', onWindowEnd);
    window.addEventListener('blur', onWindowEnd);

    return () => {
      window.removeEventListener('pointerup', onWindowEnd);
      window.removeEventListener('pointercancel', onWindowEnd);
      window.removeEventListener('blur', onWindowEnd);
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
        onPointerLeave={finishStroke}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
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
