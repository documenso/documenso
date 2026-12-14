/**
 * Easy-read view of the document being signed, for phones. Text that is plainly paragraphs is rebuilt to wrap
 * to the screen, with the signer's fields inline as buttons; everything else (tables, columns, charts, images,
 * forms) is shown as a slice of the original page, with the signer's fields marked on it and listed under it
 * (@documenso/lib/universal/reflow/build-reflow). Tapping a field runs the same steps as tapping it on the
 * original page, so the PDF is still what gets signed and sealed.
 */
import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { DIRECT_TEMPLATE_RECIPIENT_EMAIL } from '@documenso/lib/constants/direct-templates';
import { isBase64Image } from '@documenso/lib/constants/signatures';
import type { TRecipientActionAuth } from '@documenso/lib/types/document-auth';
import { ZFullFieldSchema } from '@documenso/lib/types/field';
import {
  analyzeInk,
  buildReflow,
  type ReflowBlock,
  type ReflowBox,
  type ReflowFieldBox,
  type ReflowPage,
  readPageDrawing,
  readTextItem,
} from '@documenso/lib/universal/reflow/build-reflow';
import { isFieldUnsignedAndRequired } from '@documenso/lib/utils/advanced-fields-helpers';
import { areContentsImprinted } from '@documenso/lib/utils/envelope';
import { parseCheckboxCustomText } from '@documenso/lib/utils/fields';
import { extractFullInitials } from '@documenso/lib/utils/recipient-formatter';
import type { TSignEnvelopeFieldValue } from '@documenso/trpc/server/envelope-router/sign-envelope-field.types';
import { cn } from '@documenso/ui/lib/utils';
import { useToast } from '@documenso/ui/primitives/use-toast';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { type Field, FieldType, RecipientRole, type Signature, SigningStatus } from '@prisma/client';
import { Loader2 } from 'lucide-react';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { match } from 'ts-pattern';

import { useEmbedSigningContext } from '~/components/embed/embed-signing-context';
import { handleDropdownFieldClick } from '~/utils/field-signing/dropdown-field';
import { handleEmailFieldClick } from '~/utils/field-signing/email-field';
import { handleInitialsFieldClick } from '~/utils/field-signing/initial-field';
import { handleNameFieldClick } from '~/utils/field-signing/name-field';
import { handleNumberFieldClick } from '~/utils/field-signing/number-field';
import { handleSignatureFieldClick } from '~/utils/field-signing/signature-field';
import { handleTextFieldClick } from '~/utils/field-signing/text-field';

import { useRequiredDocumentSigningAuthContext } from '../document-signing/document-signing-auth-provider';
import { useRequiredEnvelopeSigningContext } from '../document-signing/envelope-signing-provider';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

type SignerField = Field & { signature?: Signature | null };

/** Pixels per point a page is rendered at to find what is drawn on it besides text. */
const ANALYSIS_SCALE = 1.5;
/** Most pixels a page is rendered at (iOS allows canvases of about 16 million). */
const MAX_CANVAS_PIXELS = 8_000_000;
/** Body text in a slice of the original is shown at most this large, in CSS pixels. */
const MAX_SLICE_TEXT_PX = 18;

const FIELD_TYPE_LABEL: Partial<Record<FieldType, MessageDescriptor>> = {
  [FieldType.SIGNATURE]: msg`Sign here`,
  [FieldType.FREE_SIGNATURE]: msg`Sign here`,
  [FieldType.INITIALS]: msg`Initials`,
  [FieldType.NAME]: msg`Name`,
  [FieldType.EMAIL]: msg`Email`,
  [FieldType.DATE]: msg`Date`,
  [FieldType.TEXT]: msg`Text`,
  [FieldType.NUMBER]: msg`Number`,
  [FieldType.DROPDOWN]: msg`Select`,
  [FieldType.CHECKBOX]: msg`Checkbox`,
  [FieldType.RADIO]: msg`Choose`,
};

type LoadedItem = { pdf: PDFDocumentProxy; pages: ReflowPage[] };

const readBytes = async (data: Uint8Array | string) => {
  if (typeof data !== 'string') {
    return new Uint8Array(data);
  }

  const response = await fetch(data);

  if (!response.ok) {
    throw new Error(`Failed to fetch PDF data: ${response.status}`);
  }

  return new Uint8Array(await response.arrayBuffer());
};

const scaleWithin = (page: PDFPageProxy, wanted: number) => {
  const { width, height } = page.getViewport({ scale: 1 });

  return Math.min(wanted, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
};

const renderPage = async (page: PDFPageProxy, scale: number) => {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');

  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);

  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    throw new Error('Canvas is not available');
  }

  await page.render({ canvasContext: context, viewport, canvas }).promise;

  return { canvas, context };
};

// Safari keeps a canvas's memory until it is resized.
const releaseCanvas = (canvas: HTMLCanvasElement) => {
  canvas.width = 0;
  canvas.height = 0;
};

const readPage = async (page: PDFPageProxy): Promise<ReflowPage> => {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();

  // Also loads the page's fonts, whose names say which text is bold or italic.
  const operators = await page.getOperatorList();
  const drawing = readPageDrawing(operators.fnArray, operators.argsArray, pdfjsLib.OPS, viewport.transform);

  const fontName = (id: string) => {
    try {
      return page.commonObjs.has(id) ? (page.commonObjs.get(id)?.name ?? id) : id;
    } catch {
      return id;
    }
  };

  // Origin at the top left of the page, as field positions use.
  const items = content.items.flatMap((item) =>
    'str' in item
      ? [readTextItem(item, pdfjsLib.Util.transform(viewport.transform, item.transform), fontName(item.fontName))]
      : [],
  );

  const scale = scaleWithin(page, ANALYSIS_SCALE);
  const { canvas, context } = await renderPage(page, scale);

  try {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const ink = analyzeInk({ data: image.data, width: canvas.width, height: canvas.height, scale }, items);

    return {
      pageNumber: page.pageNumber,
      width: viewport.width,
      height: viewport.height,
      items,
      ink,
      images: drawing.images,
      invisibleText: drawing.invisibleText,
    };
  } finally {
    releaseCanvas(canvas);
  }
};

const sliceKey = (itemId: string, block: Extract<ReflowBlock, { kind: 'original' }>) =>
  [itemId, block.page, block.box.x, block.box.y, block.box.width, block.box.height].map(String).join(':');

/** What a filled-in field says, as text (signatures are shown as drawn). */
const fieldValueText = (field: SignerField): string | null => {
  const meta = (field.fieldMeta ?? {}) as {
    type?: string;
    text?: string;
    value?: string;
    readOnly?: boolean;
    values?: { value?: string; checked?: boolean }[];
  };
  const options = meta.values ?? [];
  const optionLabel = (index: number) => options[index]?.value?.trim() || String(index + 1);

  if (field.type === FieldType.CHECKBOX) {
    let checked: number[] = [];

    try {
      checked = field.inserted
        ? parseCheckboxCustomText(field.customText)
        : options.flatMap((option, index) => (option.checked ? [index] : []));
    } catch {
      checked = [];
    }

    return checked.length > 0 ? checked.map((index) => `☑ ${optionLabel(index)}`).join(', ') : null;
  }

  if (field.type === FieldType.RADIO) {
    const index = field.inserted ? Number(field.customText) : options.findIndex((option) => option.checked);

    return index >= 0 && Number.isFinite(index) ? `◉ ${optionLabel(index)}` : null;
  }

  if (field.inserted) {
    return field.customText || null;
  }

  return meta.readOnly ? (meta.type === 'text' ? meta.text : meta.value) || null : null;
};

/** Serialises a field value for the embed `onFieldSigned` callback, as EnvelopeSignerPageRenderer does. */
const toEmbedFieldValue = (value: unknown): string | undefined => (value ? JSON.stringify(value) : undefined);

/** The signed value of a field from the server response, in the shape the client sends for its type. */
const toSignedFieldValue = (field: Pick<Field, 'type' | 'customText'>): unknown =>
  match(field.type)
    .with(FieldType.CHECKBOX, () => parseCheckboxCustomText(field.customText))
    .with(FieldType.RADIO, () => (field.customText === '' ? null : Number(field.customText)))
    .otherwise(() => field.customText);

export type ReflowDocumentProps = {
  /** Called for a field this view can't fill (checkbox, radio) or a document it can't show. */
  onShowOriginal: () => void;
};

export default function ReflowDocument({ onShowOriginal }: ReflowDocumentProps) {
  const { t, i18n } = useLingui();
  const { envelopeItems, currentEnvelopeItem, signatures } = useCurrentEnvelopeRender();
  const { sessionData } = useOptionalSession();
  const { executeActionAuthProcedure } = useRequiredDocumentSigningAuthContext();
  const { toast } = useToast();
  const { onFieldSigned, onFieldUnsigned, onSignatureChanged } = useEmbedSigningContext() || {};

  const {
    envelopeData,
    recipient,
    recipientFields,
    recipientFieldsRemaining,
    showPendingFieldTooltip,
    signField: signFieldInternal,
    email,
    setEmail,
    fullName,
    setFullName,
    signature,
    setSignature,
    selectedAssistantRecipientFields,
    selectedAssistantRecipient,
    isDirectTemplate,
    signingFieldIds,
  } = useRequiredEnvelopeSigningContext();

  const { envelope } = envelopeData;

  // Every document of the envelope is read up front, so switching documents (or "Next field") is instant.
  const [loaded, setLoaded] = useState<Record<string, LoadedItem | 'error'>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [loadingFieldIds, setLoadingFieldIds] = useState<number[]>([]);

  const currentItemIdRef = useRef(currentEnvelopeItem?.id);
  currentItemIdRef.current = currentEnvelopeItem?.id;

  useEffect(() => {
    let cancelled = false;
    const opened: PDFDocumentProxy[] = [];

    const load = async () => {
      const ordered = [...envelopeItems].sort(
        (a, b) => Number(b.id === currentItemIdRef.current) - Number(a.id === currentItemIdRef.current),
      );

      for (const item of ordered) {
        if (cancelled) {
          return;
        }

        try {
          const pdf = await pdfjsLib.getDocument({ data: await readBytes(item.data), cMapUrl: '/static/cmaps/' })
            .promise;

          opened.push(pdf);

          const pages: ReflowPage[] = [];

          for (let pageNumber = 1; pageNumber <= pdf.numPages && !cancelled; pageNumber++) {
            if (item.id === currentItemIdRef.current) {
              setProgress({ done: pageNumber - 1, total: pdf.numPages });
            }

            pages.push(await readPage(await pdf.getPage(pageNumber)));
          }

          if (!cancelled) {
            setLoaded((prev) => ({ ...prev, [item.id]: { pdf, pages } }));
          }
        } catch (err) {
          console.error('[reflow] could not read', item.title, err);

          if (!cancelled) {
            setLoaded((prev) => ({ ...prev, [item.id]: 'error' }));
          }
        }
      }
    };

    void load();

    return () => {
      cancelled = true;

      for (const pdf of opened) {
        void pdf.destroy();
      }
    };
  }, [envelopeItems]);

  const fields = useMemo((): SignerField[] => {
    const all = recipient.role === RecipientRole.ASSISTANT ? selectedAssistantRecipientFields : recipientFields;

    return all.filter((field) => field.envelopeItemId === currentEnvelopeItem?.id);
  }, [recipient.role, recipientFields, selectedAssistantRecipientFields, currentEnvelopeItem?.id]);

  // What other recipients have signed is shown too, as on the original page.
  const otherFields = useMemo(
    (): (SignerField & { recipientName: string })[] =>
      envelope.recipients
        .filter((r) => r.signingStatus === SigningStatus.SIGNED)
        .flatMap((r) =>
          r.fields
            .filter(
              (field) =>
                field.envelopeItemId === currentEnvelopeItem?.id &&
                (field.inserted || (field.fieldMeta as { readOnly?: boolean } | null)?.readOnly),
            )
            .map((field) => ({ ...(field as SignerField), recipientName: r.name || r.email })),
        ),
    [envelope.recipients, currentEnvelopeItem?.id],
  );

  const item = currentEnvelopeItem ? loaded[currentEnvelopeItem.id] : undefined;
  const pages = item && item !== 'error' ? item.pages : null;

  const boxOf = (field: Field, page: ReflowPage): ReflowFieldBox => ({
    id: field.id,
    page: field.page,
    x: (Number(field.positionX) / 100) * page.width,
    y: (Number(field.positionY) / 100) * page.height,
    width: (Number(field.width) / 100) * page.width,
    height: (Number(field.height) / 100) * page.height,
  });

  const layout = useMemo(() => {
    if (!pages) {
      return null;
    }

    const boxes = [...fields, ...otherFields].flatMap((field) => {
      const page = pages.find((p) => p.pageNumber === field.page);

      return page ? [boxOf(field, page)] : [];
    });

    return buildReflow(pages, boxes);
    // Only where fields are matters, not what they hold.
  }, [pages, fields.map((f) => f.id).join(), otherFields.map((f) => f.id).join()]);

  // Content added on the pages before sending is drawn over them until the envelope is sent.
  const hasLiveContents =
    !areContentsImprinted(envelope.status) &&
    envelope.contents.some((content) => content.envelopeItemId === currentEnvelopeItem?.id);

  const fieldsById = useMemo(() => new Map(fields.map((field) => [field.id, field])), [fields]);
  const otherFieldsById = useMemo(() => new Map(otherFields.map((field) => [field.id, field])), [otherFields]);

  // Slices of the original pages, rendered for the screen they are shown on.
  const containerRef = useRef<HTMLDivElement>(null);
  const [contentWidth, setContentWidth] = useState(0);
  const [sliceUrls, setSliceUrls] = useState<Record<string, string>>({});
  const requestedSlices = useRef(new Set<string>());
  const sliceUrlList = useRef<string[]>([]);

  useEffect(() => {
    const measure = () => {
      const element = containerRef.current;

      if (element) {
        const style = window.getComputedStyle(element);

        setContentWidth(element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      }
    };

    measure();
    window.addEventListener('resize', measure);

    return () => window.removeEventListener('resize', measure);
  }, [layout]);

  useEffect(() => {
    return () => {
      for (const url of sliceUrlList.current) {
        URL.revokeObjectURL(url);
      }
    };
  }, []);

  const sliceWidth = (box: ReflowBox) =>
    Math.min(contentWidth, box.width * (MAX_SLICE_TEXT_PX / (layout?.bodySize || 10)));

  useEffect(() => {
    if (!layout || !item || item === 'error' || !currentEnvelopeItem || contentWidth <= 0) {
      return;
    }

    const itemId = currentEnvelopeItem.id;
    const wanted = layout.blocks.flatMap((block) =>
      block.kind === 'original' && !requestedSlices.current.has(sliceKey(itemId, block)) ? [block] : [],
    );

    if (wanted.length === 0) {
      return;
    }

    for (const block of wanted) {
      requestedSlices.current.add(sliceKey(itemId, block));
    }

    const pixelRatio = Math.min(window.devicePixelRatio || 1, 3);
    const pageNumbers = [...new Set(wanted.map((block) => block.page))];

    const render = async () => {
      for (const pageNumber of pageNumbers) {
        const onPage = wanted.filter((block) => block.page === pageNumber);

        try {
          const page = await item.pdf.getPage(pageNumber);
          const scale = scaleWithin(
            page,
            Math.max(...onPage.map((block) => (sliceWidth(block.box) * pixelRatio) / block.box.width)),
          );
          const { canvas } = await renderPage(page, scale);

          for (const block of onPage) {
            const { box } = block;
            const slice = document.createElement('canvas');

            slice.width = Math.max(1, Math.round(box.width * scale));
            slice.height = Math.max(1, Math.round(box.height * scale));
            slice
              .getContext('2d')
              ?.drawImage(
                canvas,
                box.x * scale,
                box.y * scale,
                slice.width,
                slice.height,
                0,
                0,
                slice.width,
                slice.height,
              );

            const blob = await new Promise<Blob | null>((resolve) => slice.toBlob(resolve, 'image/png'));

            releaseCanvas(slice);

            if (blob) {
              const url = URL.createObjectURL(blob);

              sliceUrlList.current.push(url);
              setSliceUrls((prev) => ({ ...prev, [sliceKey(itemId, block)]: url }));
            }
          }

          releaseCanvas(canvas);
        } catch (err) {
          console.error('[reflow] could not draw page', pageNumber, err);
          for (const block of onPage) {
            requestedSlices.current.delete(sliceKey(itemId, block));
          }
        }
      }
    };

    void render();
  }, [layout, item, currentEnvelopeItem?.id, contentWidth]);

  const signField = async (fieldId: number, payload: TSignEnvelopeFieldValue, authOptions?: TRecipientActionAuth) => {
    try {
      const signedFields = await signFieldInternal(fieldId, payload, authOptions);

      // As in EnvelopeSignerPageRenderer: signing a grouped field updates the rest of its group,
      // so the embedding page hears about every field in the response.
      for (const signedField of signedFields) {
        if (signedField.inserted && onFieldSigned) {
          const value =
            signedField.id === fieldId
              ? toEmbedFieldValue(payload.value)
              : toEmbedFieldValue(toSignedFieldValue(signedField));

          onFieldSigned({ fieldId: signedField.id, value, isBase64: value ? isBase64Image(value) : undefined });
        }

        if (!signedField.inserted && onFieldUnsigned) {
          onFieldUnsigned({ fieldId: signedField.id });
        }
      }
    } catch (err) {
      console.error(err);

      toast({
        title: t`Error`,
        description: t`An error occurred while signing the field.`,
        variant: 'destructive',
      });

      throw err;
    }
  };

  const withLoading = async (fieldId: number, action: () => Promise<void>) => {
    setLoadingFieldIds((prev) => [...prev, fieldId]);

    try {
      await action();
    } catch {
      // signField has already shown the error toast.
    } finally {
      setLoadingFieldIds((prev) => prev.filter((id) => id !== fieldId));
    }
  };

  // Mirrors EnvelopeSignerPageRenderer's field click, so both views sign a field the same way.
  const onFieldClick = (unparsedField: SignerField) => {
    if (unparsedField.fieldMeta && (unparsedField.fieldMeta as { readOnly?: boolean }).readOnly) {
      return;
    }

    if (loadingFieldIds.includes(unparsedField.id) || signingFieldIds.has(unparsedField.id)) {
      return;
    }

    let localEmail: string | null = email;
    let localFullName: string | null = fullName;
    let placeholderEmail: string | null = null;

    if (recipient.role === RecipientRole.ASSISTANT) {
      localEmail = selectedAssistantRecipient?.email || null;
      localFullName = selectedAssistantRecipient?.name || null;
    }

    if (isDirectTemplate) {
      placeholderEmail = sessionData?.user?.email || email || recipient.email;

      if (!placeholderEmail || placeholderEmail === DIRECT_TEMPLATE_RECIPIENT_EMAIL) {
        placeholderEmail = null;
      }
    }

    const field = ZFullFieldSchema.parse(unparsedField);

    match(field)
      .with({ type: FieldType.TEXT }, (f) => {
        void handleTextFieldClick({ field: f, text: null }).then(
          async (payload) => payload && (await withLoading(f.id, async () => signField(f.id, payload))),
        );
      })
      .with({ type: FieldType.NUMBER }, (f) => {
        void handleNumberFieldClick({ field: f, number: null }).then(
          async (payload) => payload && (await withLoading(f.id, async () => signField(f.id, payload))),
        );
      })
      .with({ type: FieldType.EMAIL }, (f) => {
        void handleEmailFieldClick({ field: f, email: localEmail, placeholderEmail }).then(async (payload) => {
          if (payload) {
            await withLoading(f.id, async () => signField(f.id, payload));
          }

          if (payload?.value) {
            setEmail(payload.value);
          }
        });
      })
      .with({ type: FieldType.INITIALS }, (f) => {
        const initials = localFullName ? extractFullInitials(localFullName) : null;

        void handleInitialsFieldClick({ field: f, initials }).then(
          async (payload) => payload && (await withLoading(f.id, async () => signField(f.id, payload))),
        );
      })
      .with({ type: FieldType.NAME }, (f) => {
        void handleNameFieldClick({ field: f, name: localFullName }).then(async (payload) => {
          if (payload) {
            await withLoading(f.id, async () => signField(f.id, payload));
          }

          if (payload?.value) {
            setFullName(payload.value);
          }
        });
      })
      .with({ type: FieldType.DROPDOWN }, (f) => {
        void handleDropdownFieldClick({ field: f, text: null }).then(
          async (payload) => payload && (await withLoading(f.id, async () => signField(f.id, payload))),
        );
      })
      .with({ type: FieldType.DATE }, (f) => {
        void withLoading(f.id, async () => signField(f.id, { type: FieldType.DATE, value: !f.inserted }));
      })
      .with({ type: FieldType.SIGNATURE }, (f) => {
        void handleSignatureFieldClick({
          field: f,
          fullName,
          signature,
          typedSignatureEnabled: envelope.documentMeta.typedSignatureEnabled,
          uploadSignatureEnabled: envelope.documentMeta.uploadSignatureEnabled,
          drawSignatureEnabled: envelope.documentMeta.drawSignatureEnabled,
        }).then(async (payload) => {
          if (!payload) {
            return;
          }

          if (payload.value) {
            await withLoading(f.id, async () => {
              await executeActionAuthProcedure({
                onReauthFormSubmit: async (authOptions) => {
                  await signField(f.id, payload, authOptions);
                },
                actionTarget: f.type,
              });
            });

            setSignature(payload.value);
            onSignatureChanged?.(payload.value);
          } else {
            await withLoading(f.id, async () => signField(f.id, payload));
          }
        });
      })
      // Checkbox and radio options are laid out on the page itself, so they are filled in on the original page.
      .otherwise(() => onShowOriginal());
  };

  if (!currentEnvelopeItem) {
    return null;
  }

  if (item === 'error' || hasLiveContents) {
    return (
      <div className="w-full max-w-[680px] rounded-lg border bg-white px-5 py-8 text-center text-neutral-700">
        <p className="mb-4">
          <Trans>This document can only be shown as the original page.</Trans>
        </p>
        <button
          type="button"
          className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground"
          onClick={onShowOriginal}
        >
          <Trans>Show the original page</Trans>
        </button>
      </div>
    );
  }

  if (!layout || !pages) {
    return (
      <div className="flex w-full max-w-[680px] items-center justify-center rounded-lg border bg-white py-24 text-neutral-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" />
        {progress && progress.total > 1 ? (
          <Trans>
            Loading document… {progress.done} of {progress.total}
          </Trans>
        ) : (
          <Trans>Loading document…</Trans>
        )}
      </div>
    );
  }

  const nextFieldId =
    showPendingFieldTooltip && recipientFieldsRemaining[0]?.envelopeItemId === currentEnvelopeItem.id
      ? recipientFieldsRemaining[0].id
      : null;

  const signatureOf = (field: SignerField) => {
    const fromRender = signatures.find((s) => s.fieldId === field.id);

    return {
      image: field.signature?.signatureImageAsBase64 ?? fromRender?.signatureImageAsBase64 ?? null,
      typed: field.signature?.typedSignature ?? fromRender?.typedSignature ?? null,
    };
  };

  const isReadOnly = (field: SignerField) => Boolean((field.fieldMeta as { readOnly?: boolean } | null)?.readOnly);

  const isSignatureField = (field: SignerField) =>
    field.type === FieldType.SIGNATURE || field.type === FieldType.FREE_SIGNATURE;

  const renderField = (field: SignerField) => {
    const meta = (field.fieldMeta ?? {}) as {
      label?: string;
      placeholder?: string;
      readOnly?: boolean;
      required?: boolean;
    };
    const isLoading = loadingFieldIds.includes(field.id) || signingFieldIds.has(field.id);
    const isValidating = showPendingFieldTooltip && isFieldUnsignedAndRequired(field);
    const isSignature = isSignatureField(field);

    let content: ReactNode;

    if (field.inserted && isSignature) {
      const { image, typed } = signatureOf(field);

      content = image ? (
        <img src={image} alt={t`Signature`} className="h-10 max-w-[220px] object-contain" />
      ) : (
        <span className="font-signature text-2xl leading-none">{typed || t`Signed`}</span>
      );
    } else if (field.inserted || (meta.readOnly && fieldValueText(field))) {
      content = <span>{fieldValueText(field) || '✓'}</span>;
    } else {
      const typeLabel = FIELD_TYPE_LABEL[field.type];

      content = (
        <span>
          {meta.label || meta.placeholder || (typeLabel ? i18n._(typeLabel) : t`Fill in`)}
          {meta.required !== false && !meta.readOnly && <span className="text-red-500"> *</span>}
        </span>
      );
    }

    return (
      <button
        key={field.id}
        type="button"
        id={field.id === nextFieldId ? 'field-tooltip' : undefined}
        data-reflow-field-id={field.id}
        disabled={meta.readOnly || isLoading}
        onClick={() => onFieldClick(field)}
        className={cn(
          'mx-0.5 my-0.5 inline-flex min-h-[34px] max-w-full items-center rounded-md border-2 px-2 py-0.5 text-left align-middle text-[15px] leading-snug transition-colors',
          isSignature && !field.inserted && 'min-w-[160px] py-2',
          field.inserted && 'border-green-500/80 bg-green-50 text-neutral-900',
          !field.inserted && !isValidating && 'border-green-400 bg-green-50/60 text-neutral-500',
          !field.inserted && isValidating && 'border-orange-400 bg-orange-50 text-orange-800',
          meta.readOnly && 'border-neutral-300 bg-neutral-50 text-neutral-500',
        )}
      >
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : content}
      </button>
    );
  };

  /** A filled-in value drawn inside a field's box on a slice of the original, scaled with it. */
  const renderValueInBox = (field: SignerField, page: ReflowPage) => {
    const box = boxOf(field, page);

    if (isSignatureField(field)) {
      const { image, typed } = signatureOf(field);

      if (image) {
        return <img src={image} alt={t`Signature`} className="h-full w-full object-contain" />;
      }

      if (!typed) {
        return null;
      }

      return (
        <svg viewBox={`0 0 ${box.width} ${box.height}`} className="h-full w-full" aria-label={typed}>
          <text
            x={2}
            y={box.height / 2}
            dominantBaseline="central"
            fontSize={box.height * 0.7}
            className="font-signature"
          >
            {typed}
          </text>
        </svg>
      );
    }

    const value = fieldValueText(field);

    if (!value) {
      return null;
    }

    return (
      <svg viewBox={`0 0 ${box.width} ${box.height}`} className="h-full w-full" aria-label={value}>
        <text x={2} y={box.height / 2} dominantBaseline="central" fontSize={Math.min(box.height * 0.7, 11)} fill="#111">
          {value}
        </text>
      </svg>
    );
  };

  const renderOriginal = (block: Extract<ReflowBlock, { kind: 'original' }>, index: number) => {
    const page = pages.find((p) => p.pageNumber === block.page);

    if (!page) {
      return null;
    }

    const { box } = block;
    const url = sliceUrls[sliceKey(currentEnvelopeItem.id, block)];
    const own = block.fieldIds.flatMap((id) => fieldsById.get(id) ?? []);
    const others = block.fieldIds.flatMap((id) => otherFieldsById.get(id) ?? []);

    const placeOf = (field: SignerField) => {
      const f = boxOf(field, page);

      return {
        left: `${((f.x - box.x) / box.width) * 100}%`,
        top: `${((f.y - box.y) / box.height) * 100}%`,
        width: `${(f.width / box.width) * 100}%`,
        height: `${(f.height / box.height) * 100}%`,
      };
    };

    return (
      <figure key={`original-${block.page}-${index}`} className="my-4">
        <div
          className="relative mx-auto max-w-full overflow-hidden rounded-md border border-neutral-200 bg-white"
          style={{ width: sliceWidth(box) || '100%', aspectRatio: `${box.width} / ${box.height}` }}
        >
          {url ? (
            <img src={url} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none" />
          ) : (
            <div className="absolute inset-0 animate-pulse bg-neutral-100" />
          )}

          {others.map((field) => (
            <div
              key={field.id}
              title={field.recipientName}
              className="pointer-events-none absolute overflow-hidden"
              style={placeOf(field)}
            >
              {renderValueInBox(field, page)}
            </div>
          ))}

          {own.map((field, number) => {
            const isValidating = showPendingFieldTooltip && isFieldUnsignedAndRequired(field);

            return (
              <button
                key={field.id}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onClick={() => onFieldClick(field)}
                className={cn(
                  'absolute overflow-hidden rounded-sm border-2',
                  field.inserted ? 'border-green-500/70 bg-white/60' : 'border-green-500 bg-green-400/20',
                  !field.inserted && isValidating && 'border-orange-400 bg-orange-300/30',
                )}
                style={placeOf(field)}
              >
                {(field.inserted || isReadOnly(field)) && renderValueInBox(field, page)}
                {!field.inserted && !isReadOnly(field) && (
                  <span className="absolute top-1/2 left-0.5 flex aspect-square h-[90%] max-h-4 min-h-2.5 -translate-y-1/2 items-center justify-center rounded-full bg-green-600 font-semibold text-[9px] text-white leading-none">
                    {number + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {own.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {own.map((field, number) => (
              <div key={field.id} className="flex flex-wrap items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-green-600 font-semibold text-white text-xs">
                  {number + 1}
                </span>
                {block.labels[field.id] && (
                  <span className="text-[15px] text-neutral-600">{block.labels[field.id]}</span>
                )}
                {renderField(field)}
              </div>
            ))}
          </div>
        )}
      </figure>
    );
  };

  /** Another recipient's filled-in value, in the text. */
  const renderOtherValue = (field: SignerField & { recipientName: string }) => {
    if (isSignatureField(field)) {
      const { image, typed } = signatureOf(field);

      return image ? (
        <img
          key={field.id}
          src={image}
          alt={t`Signature`}
          title={field.recipientName}
          className="mx-0.5 inline-block h-10 max-w-[220px] object-contain align-middle"
        />
      ) : (
        <span key={field.id} title={field.recipientName} className="mx-0.5 font-signature text-2xl leading-none">
          {typed}
        </span>
      );
    }

    return (
      <span key={field.id} title={field.recipientName} className="underline decoration-neutral-400 underline-offset-4">
        {fieldValueText(field)}
      </span>
    );
  };

  return (
    <div
      ref={containerRef}
      className="w-full max-w-[680px] rounded-lg border bg-white px-4 py-5 font-sans text-[16px] text-neutral-900 leading-relaxed shadow-sm sm:px-8"
    >
      {layout.blocks.map((block, index) => {
        if (block.kind === 'rule') {
          return <hr key={`rule-${block.page}-${index}`} className="my-4 border-neutral-300" />;
        }

        if (block.kind === 'original') {
          return renderOriginal(block, index);
        }

        return (
          <p
            key={`text-${block.page}-${index}`}
            className={cn('mb-3 break-words', block.indent && 'ml-3', block.align === 'center' && 'text-center')}
            style={{ fontSize: `${block.scale}em` }}
          >
            {block.runs.map((run, runIndex) => {
              if (run.kind === 'field') {
                const own = fieldsById.get(run.fieldId);

                if (own) {
                  return renderField(own);
                }

                const other = otherFieldsById.get(run.fieldId);

                return other ? renderOtherValue(other) : null;
              }

              return (
                <span
                  key={runIndex}
                  className={cn(
                    run.bold && 'font-bold',
                    run.italic && 'italic',
                    run.filled && 'underline decoration-neutral-400 underline-offset-4',
                  )}
                >
                  {run.text}
                </span>
              );
            })}
          </p>
        );
      })}
    </div>
  );
}
