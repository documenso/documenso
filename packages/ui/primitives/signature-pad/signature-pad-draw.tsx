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

type StrokeSession =
  | {
      status: 'outside';
      pointerId: number;
      pointerType: string;
    }
  | {
      status: 'drawing';
      pointerId: number;
      pointerType: string;
      points: [Point, ...Point[]];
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
  const $session = useRef<StrokeSession | null>(null);
  const $lines = useRef<Point[][]>([]);

  const [isPressed, setIsPressed] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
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

  const toCanvasPoint = (event: PadPointerEvent) => Point.fromEvent(event, SIGNATURE_CANVAS_DPI, $el.current);

  const isPrimaryContact = (event: PadPointerEvent) => event.pointerType === 'touch' || (event.buttons & 1) === 1;

  const setSession = (next: StrokeSession | null) => {
    $session.current = next;
    setIsPressed(next?.status === 'drawing');
  };

  const redrawCanvas = (activePoints?: Point[]) => {
    const canvas = $el.current;
    const ctx = canvas?.getContext('2d');

    if (!canvas || !ctx) {
      return;
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if ($imageData.current) {
      ctx.putImageData($imageData.current, 0, 0);
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = selectedColor;

    const fill = (line: Point[]) => {
      ctx.fill(new Path2D(getSvgPathFromStroke(getStroke(line, perfectFreehandOptions))));
    };

    $lines.current.forEach(fill);

    if (activePoints) {
      fill(activePoints);
    }
  };

  const startLine = (event: PadPointerEvent) => {
    if (event.cancelable) {
      event.preventDefault();
    }

    setSession({
      status: 'drawing',
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      points: [toCanvasPoint(event)],
    });
  };

  const commitStroke = (options: { finalPoint?: Point; suspend?: boolean } = {}) => {
    const session = $session.current;

    if (!session) {
      return;
    }

    // Leaving finishes this segment, but the same press can resume when it re-enters.
    setSession(
      options.suspend
        ? {
            status: 'outside',
            pointerId: session.pointerId,
            pointerType: session.pointerType,
          }
        : null,
    );

    if (session.status !== 'drawing') {
      return;
    }

    const points = options.finalPoint ? [...session.points, options.finalPoint] : session.points;

    if (options.finalPoint) {
      redrawCanvas(points);
    }

    if (points.length < 2 || !$el.current) {
      return;
    }

    $lines.current = [...$lines.current, points];
    setCanUndo(true);

    const isValid = checkSignatureValidity($el);
    setIsSignatureValid(isValid);

    if (isValid) {
      onChange($el.current.toDataURL());
    }
  };

  const onPointerDown = (event: PadPointerEvent) => {
    if (!event.isPrimary || event.button !== 0) {
      return;
    }

    const session = $session.current;

    if (session) {
      // Only one active primary pointer exists per pointerType, so a new primary press
      // of the same type means a prior pointerup/pointercancel was missed.
      if (event.pointerType === session.pointerType) {
        commitStroke();
      } else {
        // A resting palm can be the primary touch before the pen makes contact.
        const canReplaceRestingTouch =
          event.pointerType === 'pen' &&
          session.status === 'drawing' &&
          session.pointerType === 'touch' &&
          session.points.length === 1;

        if (!canReplaceRestingTouch) {
          return;
        }
      }
    }

    startLine(event);
  };

  const onPointerEnter = (event: PadPointerEvent) => {
    const session = $session.current;

    if (session?.status !== 'outside' || event.pointerId !== session.pointerId) {
      return;
    }

    if (isPrimaryContact(event)) {
      startLine(event);
    } else {
      setSession(null);
    }
  };

  const onPointerMove = (event: PadPointerEvent) => {
    const session = $session.current;

    if (session?.status !== 'drawing' || event.pointerId !== session.pointerId) {
      return;
    }

    if (!isPrimaryContact(event)) {
      commitStroke();
      return;
    }

    if (event.cancelable) {
      event.preventDefault();
    }

    const point = toCanvasPoint(event);
    const lastPoint = session.points[session.points.length - 1];

    if (point.distanceTo(lastPoint) > 5) {
      session.points.push(point);
      redrawCanvas(session.points);
    }
  };

  const onCanvasPointerEnd = (event: PadPointerEvent, options: { appendPoint: boolean; suspend?: boolean }) => {
    const session = $session.current;

    if (!session || event.pointerId !== session.pointerId) {
      return;
    }

    if (session.status === 'drawing' && event.cancelable) {
      event.preventDefault();
    }

    commitStroke({
      finalPoint: options.appendPoint ? toCanvasPoint(event) : undefined,
      suspend: options.suspend,
    });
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

    $lines.current = [];
    setSession(null);
    setCanUndo(false);
    setIsSignatureValid(null);
  };

  const onUndoClick = () => {
    if ($lines.current.length === 0 || !$el.current) {
      return;
    }

    $lines.current = $lines.current.slice(0, -1);
    setCanUndo($lines.current.length > 0);
    redrawCanvas();

    const isEmptySignature = $lines.current.length === 0 && !$imageData.current;
    const isValidSignature = isEmptySignature ? false : checkSignatureValidity($el);

    setIsSignatureValid(isEmptySignature ? null : isValidSignature);
    onChange(isValidSignature ? $el.current.toDataURL() : '');
  };

  const onWindowEnd = useEffectEvent((event: PointerEvent | FocusEvent) => {
    if ('pointerId' in event && event.pointerId !== $session.current?.pointerId) {
      return;
    }

    // A blur or release outside the pad has no reliable final point. Save the ink already drawn.
    commitStroke();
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

  // Strokes have no colour of their own, so a new pick recolours the whole signature and must be saved again.
  useEffect(() => {
    if ($lines.current.length === 0 || !$el.current) {
      return;
    }

    redrawCanvas();

    if (checkSignatureValidity($el)) {
      onChange($el.current.toDataURL());
    }
  }, [selectedColor]);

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
        onPointerLeave={(event) => onCanvasPointerEnd(event, { appendPoint: true, suspend: true })}
        onPointerUp={(event) => onCanvasPointerEnd(event, { appendPoint: true })}
        onPointerCancel={(event) => onCanvasPointerEnd(event, { appendPoint: false })}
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
        {canUndo && (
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
