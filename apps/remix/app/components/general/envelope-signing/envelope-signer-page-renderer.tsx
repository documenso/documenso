import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import { usePageRenderer } from '@documenso/lib/client-only/hooks/use-page-renderer';
import {
  type PageRenderData,
  useCurrentEnvelopeRender,
} from '@documenso/lib/client-only/providers/envelope-render-provider';
import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { DIRECT_TEMPLATE_RECIPIENT_EMAIL } from '@documenso/lib/constants/direct-templates';
import { isBase64Image } from '@documenso/lib/constants/signatures';
import type { TRecipientActionAuth } from '@documenso/lib/types/document-auth';
import type { TEnvelope } from '@documenso/lib/types/envelope';
import { ZFullFieldSchema } from '@documenso/lib/types/field';
import { ZFieldMetaSchema } from '@documenso/lib/types/field-meta';
import { renderStaticContents } from '@documenso/lib/universal/content-renderer/render-static-contents';
import {
  createFieldCanvasStyleCache,
  type FieldCanvasStyleCache,
} from '@documenso/lib/universal/field-renderer/field-canvas-style';
import {
  FIELD_SPINNER_NAME,
  type FieldGroupHighlightLevel,
  syncFieldGroupHighlight,
  syncFieldSpinner,
} from '@documenso/lib/universal/field-renderer/field-generic-items';
import { renderField } from '@documenso/lib/universal/field-renderer/render-field';
import { areContentsImprinted } from '@documenso/lib/utils/envelope';
import { getClientSideFieldTranslations, parseCheckboxCustomText } from '@documenso/lib/utils/fields';
import { extractFullInitials } from '@documenso/lib/utils/recipient-formatter';
import type { SigningItem } from '@documenso/lib/utils/signing-items';
import type { TSignEnvelopeFieldValue } from '@documenso/trpc/server/envelope-router/sign-envelope-field.types';
import { EnvelopeRecipientFieldTooltip } from '@documenso/ui/components/document/envelope-recipient-field-tooltip';
import { EnvelopeFieldGroupBar } from '@documenso/ui/components/field/envelope-field-group-bar';
import { EnvelopeFieldToolTip } from '@documenso/ui/components/field/envelope-field-tooltip';
import type { TRecipientColor } from '@documenso/ui/lib/recipient-colors';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { type Field, FieldType, type Recipient, RecipientRole, type Signature, SigningStatus } from '@prisma/client';
import { AnimatePresence } from 'framer-motion';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useEffect, useMemo, useRef } from 'react';
import { match } from 'ts-pattern';

import { useEmbedSigningContext } from '~/components/embed/embed-signing-context';
import { handleCheckboxFieldClick } from '~/utils/field-signing/checkbox-field';
import { handleDropdownFieldClick } from '~/utils/field-signing/dropdown-field';
import { handleEmailFieldClick } from '~/utils/field-signing/email-field';
import { handleInitialsFieldClick } from '~/utils/field-signing/initial-field';
import { handleNameFieldClick } from '~/utils/field-signing/name-field';
import { handleNumberFieldClick } from '~/utils/field-signing/number-field';
import { handleSignatureFieldClick } from '~/utils/field-signing/signature-field';
import { handleTextFieldClick } from '~/utils/field-signing/text-field';
import { scrollToSigningField } from '~/utils/scroll-to-signing-field';

import { useRequiredDocumentSigningAuthContext } from '../document-signing/document-signing-auth-provider';
import { useRequiredEnvelopeSigningContext } from '../document-signing/envelope-signing-provider';
import { useEnvelopeSigningFieldGroups } from './envelope-signing-field-group-provider';

type GenericLocalField = TEnvelope['fields'][number] & {
  recipient: Pick<Recipient, 'id' | 'name' | 'email' | 'signingStatus'>;
};

/**
 * What a field was last drawn from. The field is only redrawn when one of these changes.
 */
type CachedRenderField = Pick<Field, 'inserted' | 'customText'> & {
  isHighlightedAsPending: boolean;
};

const IS_GROUP_NAVIGABLE_ATTR = 'isGroupNavigable';

/**
 * The event a field group receives when the signer clicks on it. It is dispatched
 * from the stage by geometry (`dispatchFieldPointerClick`), never by Konva's own hit
 * detection.
 *
 * Konva finds the shape under the pointer by reading one pixel back from its hit
 * canvas (`getImageData`) and looking its colour up. Browsers and extensions that
 * protect against canvas fingerprinting (Brave Shields, Firefox fingerprinting
 * protection, anti-tracking extensions, antivirus "anti-track" features) alter the
 * pixels read back. The lookup then finds nothing — the field never reacts, with no
 * request and no error — or, worse, finds a neighbouring shape while searching
 * around the pointer, and a press on one radio option lands on another.
 *
 * Every field group on the layer has an exact position and size, so the signing page
 * does not need the hit canvas at all: the stage resolves the pressed field (and the
 * checkbox/radio item under the pointer) by geometry and fires this event on it.
 *
 * It is a click, not a press: a field dialog opened on pointerdown mounts and focuses its
 * input, then the browser's mousedown default action moves focus to <body>. Upstream
 * listens to Konva's `pointerclick` for that reason; this event keeps the same moment
 * (the release) and the same rule (pressed and released on the same target).
 */
const FIELD_POINTERCLICK_EVENT = 'fieldpointerclick';

/**
 * The field group under the pointer and, for checkbox/radio fields, the item under it.
 *
 * Nodes are judged by their own `listening` attribute, not `isListening()`: the page layer
 * itself does not listen (see `createPageCanvas`), so inheritance would hide everything.
 * Other recipients' groups are rendered with `listening(false)` and are skipped; so are
 * the non-interactive texts of generic fields.
 */
const resolveFieldUnderPointer = (stage: Konva.Stage, pageLayer: Konva.Layer) => {
  const pointer = stage.getPointerPosition();

  if (!pointer) {
    return null;
  }

  const contains = (rect: { x: number; y: number; width: number; height: number }) =>
    pointer.x >= rect.x && pointer.x <= rect.x + rect.width && pointer.y >= rect.y && pointer.y <= rect.y + rect.height;

  const isGroup = (node: Konva.Node): node is Konva.Group => node.getClassName() === 'Group';

  // Topmost first: a group moved to top on hover wins over the one it overlaps.
  const fieldGroup = pageLayer
    .getChildren()
    .filter(isGroup)
    .reverse()
    .find((group) => group.listening() && contains(group.getClientRect()));

  if (!fieldGroup) {
    return null;
  }

  // Checkbox items carry `internalCheckboxIndex`, radio items `internalRadioIndex`; the
  // field handler reads the one its type expects. Topmost first, as the hit canvas would.
  const isItem = (node: Konva.Node) =>
    node.listening() &&
    (node.getAttr('internalCheckboxIndex') !== undefined || node.getAttr('internalRadioIndex') !== undefined);

  // A press inside the field that lands on none of its items goes to the nearest one, so
  // the whole field answers, as its hover highlight says it does. An item is only as large
  // as its box and its label, and the label gets the height the field has left once 8px of
  // padding is taken at the top and at the bottom (`calculateMultiItemPosition`): in a
  // field under 16px tall the label has no height at all, and the 12px box was the only
  // target. An item under the pointer is at distance zero and still wins.
  const distanceTo = (rect: { x: number; y: number; width: number; height: number }) =>
    Math.hypot(
      Math.max(rect.x - pointer.x, 0, pointer.x - rect.x - rect.width),
      Math.max(rect.y - pointer.y, 0, pointer.y - rect.y - rect.height),
    );

  let item: Konva.Node | undefined;
  let itemDistance = Number.POSITIVE_INFINITY;

  for (const node of fieldGroup.find(isItem).reverse()) {
    const distance = distanceTo(node.getClientRect());

    if (distance < itemDistance) {
      item = node;
      itemDistance = distance;
    }
  }

  return { fieldGroup, item };
};

type ResolvedField = NonNullable<ReturnType<typeof resolveFieldUnderPointer>>;

/**
 * What the last pointer went down on, per stage. One slot is enough: a click is one
 * pointer going down and up, and a press that never becomes a click (a scroll, a pinch,
 * a cancelled touch) is simply overwritten by the next one.
 */
const pressedFields = new WeakMap<Konva.Stage, { pointerId: number; resolved: ResolvedField | null }>();

const rememberFieldPointerDown = (e: KonvaEventObject<PointerEvent>, stage: Konva.Stage, pageLayer: Konva.Layer) => {
  pressedFields.set(stage, {
    pointerId: e.pointerId,
    resolved: resolveFieldUnderPointer(stage, pageLayer),
  });
};

/**
 * Stages where a finger has just clicked a field, until its `touchend`.
 *
 * After a touch the browser still sends the mouse events it emulates (mousedown, mouseup,
 * click). They land on the dialog the click has just opened, and the mousedown moves the
 * focus out of its input: the recipient has to tap again before typing. Konva avoids them by
 * cancelling `touchstart` on the shape it hit; here no shape is ever hit. Cancelling
 * `touchend` avoids them too, and leaves a scroll that starts on a field alone.
 */
const clickedByTouch = new WeakSet<Konva.Stage>();

const cancelEmulatedMouseEvents = (e: KonvaEventObject<TouchEvent>, stage: Konva.Stage) => {
  if (clickedByTouch.delete(stage) && e.evt.cancelable) {
    e.evt.preventDefault();
  }
};

/**
 * Fires the field event when a pointer is released on the field, and on the checkbox/radio
 * item, it went down on — the rule Konva applies to its own `pointerclick`
 * (`clickStartShape === shape`). The stage's `pointerclick` alone would not do: with a
 * layer out of hit detection Konva fires it for every release, wherever the press started.
 */
const dispatchFieldPointerClick = (e: KonvaEventObject<PointerEvent>, stage: Konva.Stage, pageLayer: Konva.Layer) => {
  const pressed = pressedFields.get(stage);
  pressedFields.delete(stage);

  const resolved = resolveFieldUnderPointer(stage, pageLayer);

  if (
    !resolved ||
    !pressed?.resolved ||
    pressed.pointerId !== e.pointerId ||
    pressed.resolved.fieldGroup !== resolved.fieldGroup ||
    pressed.resolved.item !== resolved.item
  ) {
    return;
  }

  const { fieldGroup, item } = resolved;

  fieldGroup.fire(
    FIELD_POINTERCLICK_EVENT,
    {
      evt: e.evt,
      target: item ?? fieldGroup.findOne('.field-rect') ?? fieldGroup,
      pointerId: e.pointerId,
    },
    false,
  );

  if (e.evt.pointerType === 'touch') {
    clickedByTouch.add(stage);
  }
};

/**
 * Hover by geometry: fires the `mouseenter` / `mouseleave` the field groups listen to
 * (`createFieldHoverInteraction`) when the group under the pointer changes, and returns
 * that group.
 */
const hoveredFieldGroups = new WeakMap<Konva.Stage, Konva.Group | null>();

const dispatchFieldHover = (stage: Konva.Stage, pageLayer: Konva.Layer, leaving = false) => {
  const next = leaving ? null : (resolveFieldUnderPointer(stage, pageLayer)?.fieldGroup ?? null);
  const previous = hoveredFieldGroups.get(stage) ?? null;

  if (next !== previous) {
    hoveredFieldGroups.set(stage, next);
    previous?.fire('mouseleave', {}, false);
    next?.fire('mouseenter', {}, false);
  }

  return next;
};

/**
 * Takes the page layer out of Konva's hit detection and resolves fields by geometry instead:
 * every press, release and move reaches the stage. Besides correctness under canvas
 * anti-fingerprinting, this removes the cost of Konva's spiral search over altered pixels —
 * measured at ~1,800 `getImageData` reads per press and per move.
 *
 * `onHover` receives the field group under the pointer on every move, not only when it
 * changes: its caller may have cleared its own state in between (a dialog that closed).
 * It cannot be read from the target of the stage's events: with the layer out of hit
 * detection, that target is always the stage itself.
 */
const listenToFieldsByGeometry = (
  stage: Konva.Stage,
  pageLayer: Konva.Layer,
  onHover: (fieldGroup: Konva.Group | null) => void,
) => {
  pageLayer.listening(false);

  stage.off('.field-geometry');
  stage.on('pointerdown.field-geometry', (e) => rememberFieldPointerDown(e, stage, pageLayer));
  stage.on('pointerclick.field-geometry', (e) => dispatchFieldPointerClick(e, stage, pageLayer));
  stage.on('touchend.field-geometry', (e) => cancelEmulatedMouseEvents(e, stage));
  stage.on('pointermove.field-geometry', (e) => {
    // A finger scrolling over a field does not hover it, and would never report leaving it.
    if (e.evt.pointerType !== 'touch') {
      onHover(dispatchFieldHover(stage, pageLayer));
    }
  });
  stage.on('mouseleave.field-geometry', () => onHover(dispatchFieldHover(stage, pageLayer, true)));
};

export const EnvelopeSignerPageRenderer = ({ pageData }: { pageData: PageRenderData }) => {
  const { t, i18n } = useLingui();
  const { currentEnvelopeItem, contentImages, setCurrentEnvelopeItem, setRenderError } = useCurrentEnvelopeRender();
  const { sessionData } = useOptionalSession();

  const { executeActionAuthProcedure } = useRequiredDocumentSigningAuthContext();
  const { toast } = useToast();
  const analytics = useAnalytics();

  const {
    envelopeData,
    recipient,
    recipientFields,
    pendingRecipientSigningItems,
    signingFieldIds,
    showPendingFieldTooltip,
    signField: signFieldInternal,
    email: emailState,
    setEmail,
    fullName: fullNameState,
    setFullName,
    signature: signatureState,
    setSignature,
    selectedAssistantRecipientFields,
    selectedAssistantRecipient,
    isDirectTemplate,
  } = useRequiredEnvelopeSigningContext();

  const {
    groupPointerTarget,
    groupBarFieldId,
    groupHighlightFieldId,
    onCanvasPointer,
    onGroupBarPointer,
    getFieldGroupNavigation,
    navigateFieldGroup,
  } = useEnvelopeSigningFieldGroups();

  // Note: We're using refs here due to the closure within the signField function.
  const fullName = useRef(fullNameState);
  const email = useRef(emailState);
  const signature = useRef(signatureState);

  useEffect(() => {
    fullName.current = fullNameState;
    email.current = emailState;
    signature.current = signatureState;
  }, [fullNameState, emailState, signatureState]);

  const cachedRenderFields = useRef<Map<number, CachedRenderField>>(new Map());

  const { onFieldSigned, onFieldUnsigned, onSignatureChanged } = useEmbedSigningContext() || {};

  const { stage, pageLayer, konvaContainer, unscaledViewport } = usePageRenderer(
    ({ stage, pageLayer }) => createPageCanvas(stage, pageLayer),
    pageData,
  );

  const { scale, pageNumber } = pageData;

  const { envelope } = envelopeData;

  /**
   * Every field belonging to the recipient currently being signed for, across all pages.
   */
  const signableFields = useMemo(() => {
    if (recipient.role === RecipientRole.ASSISTANT) {
      return selectedAssistantRecipientFields;
    }

    return recipientFields;
  }, [recipient.role, recipientFields, selectedAssistantRecipientFields]);

  const localPageFields = useMemo(() => {
    return signableFields.filter(
      (field) => field.page === pageNumber && field.envelopeItemId === currentEnvelopeItem?.id,
    );
  }, [signableFields, pageNumber, currentEnvelopeItem?.id]);

  /**
   * IDs of every field belonging to a pending signing item, so each field of a pending
   * group is highlighted rather than just the first.
   */
  const pendingFieldIds = useMemo(
    () => new Set(pendingRecipientSigningItems.flatMap((item) => item.fields.map((field) => field.id))),
    [pendingRecipientSigningItems],
  );

  const nextPendingSigningItem = pendingRecipientSigningItems[0];

  const isFieldHighlightedAsPending = (fieldId: number) => showPendingFieldTooltip && pendingFieldIds.has(fieldId);

  /**
   * Fields on the signing page are green, orange while highlighted as pending.
   */
  const getSigningFieldColor = (field: Pick<Field, 'id' | 'fieldMeta'>): TRecipientColor => {
    if (ZFieldMetaSchema.safeParse(field.fieldMeta).data?.readOnly) {
      return 'readOnly';
    }

    return isFieldHighlightedAsPending(field.id) ? 'orange' : 'green';
  };

  /**
   * Returns fields that have been fully signed by other recipients for this specific
   * page.
   */
  const localPageOtherRecipientFields = useMemo((): GenericLocalField[] => {
    const signedRecipients = envelope.recipients.filter(
      (recipient) => recipient.signingStatus === SigningStatus.SIGNED,
    );

    return signedRecipients.flatMap((recipient) => {
      return recipient.fields
        .filter(
          (field) =>
            field.page === pageNumber &&
            field.envelopeItemId === currentEnvelopeItem?.id &&
            (field.inserted || field.fieldMeta?.readOnly),
        )
        .map((field) => ({
          ...field,
          recipient: {
            id: recipient.id,
            name: recipient.name,
            email: recipient.email,
            signingStatus: recipient.signingStatus,
            role: recipient.role,
          },
        }));
    });
  }, [envelope.recipients, pageNumber, currentEnvelopeItem?.id]);

  /**
   * The grouped field on this page whose navigation bar is shown, if any.
   */
  const groupBarField = useMemo(() => {
    const field = localPageFields.find((localField) => localField.id === groupBarFieldId);

    return field?.groupId ? field : null;
  }, [groupBarFieldId, localPageFields]);

  const groupBarNavigation = useMemo(
    () => (groupBarField ? getFieldGroupNavigation(groupBarField.id) : null),
    [groupBarField, getFieldGroupNavigation],
  );

  const onGroupBarNavigate = (direction: 'previous' | 'next') => {
    if (!groupBarField) {
      return;
    }

    const targetField = navigateFieldGroup(groupBarField.id, direction);

    if (!targetField) {
      return;
    }

    scrollToSigningField({
      field: targetField,
      currentEnvelopeItemId: currentEnvelopeItem?.id,
      setCurrentEnvelopeItem,
      skipIfVisible: true,
    });
  };

  /**
   * How strongly each field on this page is tinted as part of the highlighted group. The
   * focused field is the primary one and is tinted like a hovered field, unless the pointer
   * is actually on it in which case the canvas hover already does that.
   */
  const groupHighlightLevels = useMemo(() => {
    const levels = new Map<number, FieldGroupHighlightLevel>();

    if (groupHighlightFieldId === null) {
      return levels;
    }

    const navigation = getFieldGroupNavigation(groupHighlightFieldId);

    for (const field of navigation?.fields ?? []) {
      const isFocused = field.id === groupHighlightFieldId;
      const isUnderPointer = groupPointerTarget?.source === 'field' && groupPointerTarget.fieldId === field.id;

      if (isFocused && isUnderPointer) {
        continue;
      }

      levels.set(field.id, isFocused ? 'primary' : 'secondary');
    }

    return levels;
  }, [groupHighlightFieldId, groupPointerTarget, getFieldGroupNavigation]);

  // Read through a ref so the render path, which may run from a stale closure when the
  // stage is recreated, always paints the current highlight.
  const groupHighlightLevelsRef = useRef(groupHighlightLevels);
  groupHighlightLevelsRef.current = groupHighlightLevels;

  const unsafeRenderFieldOnLayer = (
    unparsedField: Field & { signature?: Signature | null },
    fieldCanvasStyleCache: FieldCanvasStyleCache,
  ) => {
    if (!pageLayer.current) {
      console.error('Layer not loaded yet');
      return;
    }

    const fieldToRender = ZFullFieldSchema.parse(unparsedField);

    const isValidating = isFieldHighlightedAsPending(fieldToRender.id);

    const color = getSigningFieldColor(fieldToRender);

    const { fieldGroup } = renderField({
      scale,
      pageLayer: pageLayer.current,
      field: {
        renderId: fieldToRender.id.toString(),
        ...fieldToRender,
        width: Number(fieldToRender.width),
        height: Number(fieldToRender.height),
        positionX: Number(fieldToRender.positionX),
        positionY: Number(fieldToRender.positionY),
        isValidating,
        signature: unparsedField.signature,
      },
      translations: getClientSideFieldTranslations(i18n),
      pageWidth: unscaledViewport.width,
      pageHeight: unscaledViewport.height,
      color,
      mode: 'sign',
      fieldCanvasStyleCache,
    });

    syncFieldSpinner(fieldGroup, signingFieldIds.has(fieldToRender.id));
    syncFieldGroupHighlight(fieldGroup, groupHighlightLevelsRef.current.get(fieldToRender.id) ?? null, {
      isAnimated: false,
    });

    const handleFieldGroupClick = (e: KonvaEventObject<Event>) => {
      const currentTarget = e.currentTarget as Konva.Group;
      const target = e.target as Konva.Shape;

      const foundField = localPageFields.find((f) => f.id === unparsedField.id);
      const isSigning = currentTarget.findOne(`.${FIELD_SPINNER_NAME}`) !== undefined;

      if (!foundField || isSigning || foundField.fieldMeta?.readOnly) {
        return;
      }

      let localEmail: string | null = email.current;
      let localFullName: string | null = fullName.current;
      let placeholderEmail: string | null = null;

      if (recipient.role === RecipientRole.ASSISTANT) {
        localEmail = selectedAssistantRecipient?.email || null;
        localFullName = selectedAssistantRecipient?.name || null;
      }

      // Allows us let the user set a different email than their current logged in email.
      if (isDirectTemplate) {
        placeholderEmail = sessionData?.user?.email || email.current || recipient.email;

        if (!placeholderEmail || placeholderEmail === DIRECT_TEMPLATE_RECIPIENT_EMAIL) {
          placeholderEmail = null;
        }
      }

      const parsedFoundField = ZFullFieldSchema.parse(foundField);

      match(parsedFoundField)
        /**
         * CHECKBOX FIELD.
         */
        .with({ type: FieldType.CHECKBOX }, (field) => {
          const clickedCheckboxIndex = Number(target.getAttr('internalCheckboxIndex'));

          if (Number.isNaN(clickedCheckboxIndex)) {
            return;
          }

          void signField(field.id, handleCheckboxFieldClick({ field, clickedCheckboxIndex }));
        })
        /**
         * RADIO FIELD.
         */
        .with({ type: FieldType.RADIO }, (field) => {
          const selectedRadioIndex = Number(target.getAttr('internalRadioIndex'));

          if (Number.isNaN(selectedRadioIndex)) {
            return;
          }

          // Uncheck the value if it's already pressed. Grouped radio fields with no
          // selection are inserted with an empty value, so an explicit check is required.
          const hasSelectedValue = field.inserted && field.customText !== '';
          const isAlreadySelected = hasSelectedValue && selectedRadioIndex === Number(field.customText);

          const value = isAlreadySelected ? null : selectedRadioIndex;

          void signField(field.id, {
            type: FieldType.RADIO,
            value,
          });
        })
        /**
         * NUMBER FIELD.
         */
        .with({ type: FieldType.NUMBER }, (field) => {
          void handleNumberFieldClick({ field, number: null })
            .then(async (payload) => {
              if (payload) {
                await signField(field.id, payload);
              }
            })
            // Dialogs cover the canvas, so it never sees the pointer leave the field.
            .finally(() => onCanvasPointer(null));
        })
        /**
         * TEXT FIELD.
         */
        .with({ type: FieldType.TEXT }, (field) => {
          void handleTextFieldClick({ field, text: null })
            .then(async (payload) => {
              if (payload) {
                await signField(field.id, payload);
              }
            })
            .finally(() => onCanvasPointer(null));
        })
        /**
         * EMAIL FIELD.
         */
        .with({ type: FieldType.EMAIL }, (field) => {
          void handleEmailFieldClick({ field, email: localEmail, placeholderEmail })
            .then(async (payload) => {
              if (payload) {
                await signField(field.id, payload);
              }

              if (payload?.value) {
                setEmail(payload.value);
              }
            })
            .finally(() => onCanvasPointer(null));
        })
        /**
         * INITIALS FIELD.
         */
        .with({ type: FieldType.INITIALS }, (field) => {
          const initials = localFullName ? extractFullInitials(localFullName) : null;

          void handleInitialsFieldClick({ field, initials }).then(async (payload) => {
            if (payload) {
              await signField(field.id, payload);
            }
          });
        })
        /**
         * NAME FIELD.
         */
        .with({ type: FieldType.NAME }, (field) => {
          void handleNameFieldClick({ field, name: localFullName })
            .then(async (payload) => {
              if (payload) {
                await signField(field.id, payload);
              }

              if (payload?.value) {
                setFullName(payload.value);
              }
            })
            .finally(() => onCanvasPointer(null));
        })
        /**
         * DROPDOWN FIELD.
         */
        .with({ type: FieldType.DROPDOWN }, (field) => {
          void handleDropdownFieldClick({ field, text: null })
            .then(async (payload) => {
              if (payload) {
                await signField(field.id, payload);
              }
            })
            .finally(() => onCanvasPointer(null));
        })
        /**
         * DATE FIELD.
         */
        .with({ type: FieldType.DATE }, (field) => {
          void signField(field.id, {
            type: FieldType.DATE,
            value: !field.inserted,
          });
        })
        /**
         * SIGNATURE FIELD.
         */
        .with({ type: FieldType.SIGNATURE }, (field) => {
          void handleSignatureFieldClick({
            field,
            fullName: fullName.current,
            signature: signature.current,
            typedSignatureEnabled: envelope.documentMeta.typedSignatureEnabled,
            uploadSignatureEnabled: envelope.documentMeta.uploadSignatureEnabled,
            drawSignatureEnabled: envelope.documentMeta.drawSignatureEnabled,
          }).then(async (payload) => {
            if (!payload) {
              return;
            }

            if (payload.value) {
              await executeActionAuthProcedure({
                onReauthFormSubmit: async (authOptions) => {
                  await signField(field.id, payload, authOptions);
                },
                actionTarget: field.type,
              });

              setSignature(payload.value);
              onSignatureChanged?.(payload.value);
            } else {
              await signField(field.id, payload);
            }
          });
        })
        .exhaustive();
    };

    fieldGroup.off(FIELD_POINTERCLICK_EVENT);
    fieldGroup.on(FIELD_POINTERCLICK_EVENT, handleFieldGroupClick);

    fieldGroup.setAttr(IS_GROUP_NAVIGABLE_ATTR, Boolean(fieldToRender.groupId && !fieldToRender.fieldMeta?.readOnly));
  };

  const renderFieldOnLayer = (
    unparsedField: Field & { signature?: Signature | null },
    fieldCanvasStyleCache: FieldCanvasStyleCache,
  ) => {
    try {
      unsafeRenderFieldOnLayer(unparsedField, fieldCanvasStyleCache);
    } catch (err) {
      console.error(err);

      analytics.captureException(err, {
        source: 'signing',
        location: 'page_render',
        recipientId: recipient.id,
        envelopeId: envelope.id,
      });

      setRenderError(true);
    }
  };

  const renderFields = () => {
    if (!pageLayer.current) {
      console.error('Layer not loaded yet');
      return;
    }

    const fieldCanvasStyleCache = createFieldCanvasStyleCache();

    // Render current recipient fields which have changed or are not currently rendered.
    for (const field of localPageFields) {
      const existingCachedField = cachedRenderFields.current.get(field.id);
      const isFieldCurrentlyRendered = pageLayer.current.findOne(`#${field.id}`);
      const isHighlightedAsPending = isFieldHighlightedAsPending(field.id);

      if (
        !isFieldCurrentlyRendered ||
        !existingCachedField ||
        existingCachedField.inserted !== field.inserted ||
        existingCachedField.customText !== field.customText ||
        existingCachedField.isHighlightedAsPending !== isHighlightedAsPending
      ) {
        renderFieldOnLayer(field, fieldCanvasStyleCache);

        cachedRenderFields.current.set(field.id, {
          inserted: field.inserted,
          customText: field.customText,
          isHighlightedAsPending,
        });
      }
    }

    // Render other recipient signed and inserted fields.
    for (const field of localPageOtherRecipientFields) {
      try {
        const { fieldGroup } = renderField({
          scale,
          pageLayer: pageLayer.current,
          field: {
            renderId: field.id.toString(),
            ...field,
            width: Number(field.width),
            height: Number(field.height),
            positionX: Number(field.positionX),
            positionY: Number(field.positionY),
            fieldMeta: field.fieldMeta,
          },
          translations: getClientSideFieldTranslations(i18n),
          pageWidth: unscaledViewport.width,
          pageHeight: unscaledViewport.height,
          color: 'readOnly',
          editable: false,
          mode: 'sign',
          fieldCanvasStyleCache,
        });

        // Other-recipient fields are display-only — they have no click handlers
        // and shouldn't intercept events meant for the current recipient's
        // fields. Disable hit detection on the entire group.
        fieldGroup.listening(false);
      } catch (err) {
        console.error('Unable to render one or more fields belonging to other recipients.');
        console.error(err);
      }
    }
  };

  const signField = async (
    fieldId: number,
    fieldValue: TSignEnvelopeFieldValue,
    authOptions?: TRecipientActionAuth,
  ) => {
    try {
      const signedFields = await signFieldInternal(fieldId, fieldValue, authOptions);

      // Notify the embedding page of every field that was signed or unsigned. Signing a
      // grouped field updates the rest of its group too, and those fields were not in the
      // request, so their values are taken from the server's response.
      for (const signedField of signedFields) {
        if (signedField.inserted && onFieldSigned) {
          const value =
            signedField.id === fieldId
              ? toEmbedFieldValue(fieldValue.value)
              : toEmbedFieldValue(toSignedFieldValue(signedField));

          const isBase64 = value ? isBase64Image(value) : undefined;

          onFieldSigned({ fieldId: signedField.id, value, isBase64 });
        }

        if (!signedField.inserted && onFieldUnsigned) {
          onFieldUnsigned({ fieldId: signedField.id });
        }
      }
    } catch (err) {
      console.error(err);

      analytics.captureException(err, {
        source: 'signing',
        location: 'sign_field',
        fieldType: fieldValue.type,
        recipientId: recipient.id,
        envelopeId: envelope.id,
      });

      toast({
        title: t`Error`,
        description: t`An error occurred while signing the field.`,
        variant: 'destructive',
      });

      throw err;
    }
  };

  // Direct templates are signed without being sent, so their contents are not
  // imprinted in the PDF yet and must still be rendered.
  const renderContents = () => {
    if (!pageLayer.current || areContentsImprinted(envelope.status)) {
      return;
    }

    try {
      renderStaticContents({
        contents: envelope.contents.filter(
          (content) => content.contentMeta.page === pageNumber && content.envelopeItemId === currentEnvelopeItem?.id,
        ),
        pageLayer: pageLayer.current,
        pageWidth: unscaledViewport.width,
        pageHeight: unscaledViewport.height,
        scale,
        mode: 'sign',
        images: contentImages.images,
      });
    } catch (err) {
      console.error(err);
      setRenderError(true);
    }
  };

  /**
   * Initialize the Konva page canvas and all fields and interactions.
   */
  const createPageCanvas = (currentStage: Konva.Stage, currentPageLayer: Konva.Layer) => {
    renderContents();
    renderFields();
    currentPageLayer.batchDraw();

    // Hover is resolved from whatever is under the pointer on every move, rather than from
    // per field enter and leave events, because Konva never reports the pointer leaving a
    // field which was re-rendered underneath it.
    listenToFieldsByGeometry(currentStage, currentPageLayer, (fieldGroup) =>
      onCanvasPointer(
        fieldGroup
          ? { fieldId: Number(fieldGroup.id()), isGrouped: fieldGroup.getAttr(IS_GROUP_NAVIGABLE_ATTR) === true }
          : null,
      ),
    );
  };

  /**
   * Render fields when they are changed or inserted.
   */
  useEffect(() => {
    if (!pageLayer.current || !stage.current) {
      return;
    }

    renderFields();

    pageLayer.current.batchDraw();
  }, [localPageFields, showPendingFieldTooltip, pendingFieldIds]);

  /**
   * Spinners and highlights don't change the cached field data, so sync them directly
   * whenever they change. Full re-renders pick them up through the render path.
   */
  useEffect(() => {
    if (!pageLayer.current) {
      return;
    }

    for (const field of localPageFields) {
      const fieldGroup = pageLayer.current.findOne(`#${field.id}`);

      if (fieldGroup instanceof Konva.Group) {
        syncFieldSpinner(fieldGroup, signingFieldIds.has(field.id));
        syncFieldGroupHighlight(fieldGroup, groupHighlightLevels.get(field.id) ?? null);
      }
    }

    pageLayer.current.batchDraw();
  }, [signingFieldIds, groupHighlightLevels, localPageFields]);

  /**
   * Rerender the whole page if the selected assistant recipient changes.
   */
  useEffect(() => {
    if (!pageLayer.current || !stage.current) {
      return;
    }

    // Rerender the whole page.
    pageLayer.current.destroyChildren();
    cachedRenderFields.current.clear();

    renderContents();
    renderFields();

    pageLayer.current.batchDraw();
  }, [selectedAssistantRecipient]);

  if (!currentEnvelopeItem) {
    return null;
  }

  return (
    <>
      {showPendingFieldTooltip &&
        nextPendingSigningItem &&
        nextPendingSigningItem.primaryField.envelopeItemId === currentEnvelopeItem?.id &&
        nextPendingSigningItem.primaryField.page === pageNumber && (
          <EnvelopeFieldToolTip
            key={nextPendingSigningItem.primaryField.id}
            field={nextPendingSigningItem.primaryField}
            color="warning"
            open={true}
            // A grouped field shows its group bar above it, so the tooltip goes below.
            side={nextPendingSigningItem.groupId ? 'bottom' : 'top'}
          >
            <SigningItemTooltipMessage item={nextPendingSigningItem} />
          </EnvelopeFieldToolTip>
        )}

      <AnimatePresence>
        {groupBarField && groupBarNavigation && (
          <EnvelopeFieldGroupBar
            key={groupBarField.id}
            field={groupBarField}
            position={groupBarNavigation.position}
            count={groupBarNavigation.fields.length}
            color={getSigningFieldColor(groupBarField)}
            onPrevious={() => onGroupBarNavigate('previous')}
            onNext={() => onGroupBarNavigate('next')}
            onHoverChange={(isHovering) => onGroupBarPointer(groupBarField.id, isHovering ? 'enter' : 'leave')}
          />
        )}
      </AnimatePresence>

      {localPageOtherRecipientFields.map((field) => (
        <EnvelopeRecipientFieldTooltip
          key={field.id}
          field={field}
          showFieldStatus={true}
          showRecipientTooltip={true}
        />
      ))}

      {/* The element Konva will inject it's canvas into. */}
      <div className="konva-container absolute inset-0 z-10 w-full" ref={konvaContainer}></div>
    </>
  );
};

/**
 * Explains what the recipient must do to resolve a pending signing item.
 */
const SigningItemTooltipMessage = ({ item }: { item: SigningItem }) => {
  const { validationError } = item;

  if (!validationError) {
    return <Trans>Click to insert field</Trans>;
  }

  return match(validationError.validationRule)
    .with('>=', () => (
      <Plural
        value={validationError.validationLength}
        one="Select at least # option"
        other="Select at least # options"
      />
    ))
    .with('=', () => (
      <Plural value={validationError.validationLength} one="Select exactly # option" other="Select exactly # options" />
    ))
    .with('<=', () => (
      <Plural value={validationError.validationLength} one="Select at most # option" other="Select at most # options" />
    ))
    .exhaustive();
};

/**
 * Serialises a field value for the embed `onFieldSigned` callback.
 */
const toEmbedFieldValue = (value: unknown): string | undefined => {
  return value ? JSON.stringify(value) : undefined;
};

/**
 * Derives the signed value of a field from the server response, matching the shape the
 * client would have sent for that field type.
 */
const toSignedFieldValue = (field: Pick<Field, 'type' | 'customText'>): unknown => {
  return match(field.type)
    .with(FieldType.CHECKBOX, () => parseCheckboxCustomText(field.customText))
    .with(FieldType.RADIO, () => (field.customText === '' ? null : Number(field.customText)))
    .otherwise(() => field.customText);
};
