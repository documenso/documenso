import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import { useDebouncedValue } from '@documenso/lib/client-only/hooks/use-debounced-value';
import type { TLocalField } from '@documenso/lib/client-only/hooks/use-editor-fields';
import { useLatestRef } from '@documenso/lib/client-only/hooks/use-latest-ref';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import type { EnvelopePageItemsVisibility } from '@documenso/lib/types/envelope-page-items-visibility';
import { FIELD_META_DEFAULT_VALUES } from '@documenso/lib/types/field-meta';
import {
  type FieldGroupHighlightLevel,
  syncFieldGroupHighlight,
} from '@documenso/lib/universal/field-renderer/field-generic-items';
import { MIN_FIELD_HEIGHT_PX, MIN_FIELD_WIDTH_PX } from '@documenso/lib/universal/field-renderer/field-renderer';
import { renderField } from '@documenso/lib/universal/field-renderer/render-field';
import { getClientSideFieldTranslations } from '@documenso/lib/utils/fields';
import { getOverlappingFieldPairs } from '@documenso/lib/utils/fields-overlap';
import type { TRecipientColor } from '@documenso/ui/lib/recipient-colors';
import { useLingui } from '@lingui/react/macro';
import type { FieldType } from '@prisma/client';
import { RecipientRole, SigningStatus } from '@prisma/client';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useEffect, useMemo, useRef, useState } from 'react';

import type { EnvelopeCanvas, EnvelopeCanvasBox } from './envelope-canvas-types';
import { ENVELOPE_CANVAS_GROUP_NAMES } from './envelope-canvas-types';
import {
  getEnvelopeCanvasGroupsById,
  getLiveEnvelopeCanvasGroups,
  reconcileEnvelopeCanvasGroups,
  syncEditorSelectionToCanvas,
} from './reconcile-envelope-canvas-groups';
import { findEnvelopeCanvasGroupsInBox } from './use-envelope-canvas-marquee';
import { useEnvelopeCanvasPendingCreation } from './use-envelope-canvas-pending-creation';
import type { EnvelopeCanvasSelectionApi } from './use-envelope-canvas-selection';

const PENDING_FIELD_NODE_NAME = 'pending-field-creation';

type RenderedFieldSnapshot = {
  field: TLocalField;
  isEditable: boolean;
  color: TRecipientColor;
  translations: Record<FieldType, string>;
};

type UseEnvelopeCanvasFieldsLayerOptions = {
  canvas: EnvelopeCanvas;
  selection: EnvelopeCanvasSelectionApi;
  fieldsVisibility: EnvelopePageItemsVisibility;
  applyPageItemsVisibility: () => void;
};

const hasFieldRenderChanged = (prev: TLocalField, next: TLocalField) =>
  prev.type !== next.type ||
  prev.recipientId !== next.recipientId ||
  prev.page !== next.page ||
  prev.positionX !== next.positionX ||
  prev.positionY !== next.positionY ||
  prev.width !== next.width ||
  prev.height !== next.height ||
  prev.fieldMeta !== next.fieldMeta;

export const useEnvelopeCanvasFieldsLayer = ({
  canvas,
  selection,
  fieldsVisibility,
  applyPageItemsVisibility,
}: UseEnvelopeCanvasFieldsLayerOptions) => {
  const { i18n } = useLingui();
  const analytics = useAnalytics();
  const { envelope, editorFields, getRecipientColorKey } = useCurrentEnvelopeEditor();
  const { currentEnvelopeItem, setRenderError } = useCurrentEnvelopeRender();

  const [hoveredGroupedFieldFormId, setHoveredGroupedFieldFormId] = useState<string | null>(null);

  const { stage, pageLayer, scale, pageNumber, unscaledViewport, scaledViewport } = canvas;
  const { fieldGroups: selectedGroups, isTransforming } = selection;

  const pending = useEnvelopeCanvasPendingCreation({ canvas, nodeName: PENDING_FIELD_NODE_NAME });

  const fieldTranslations = useMemo(() => getClientSideFieldTranslations(i18n), [i18n]);

  const editableRecipientIds = useMemo(() => {
    const recipientsWithInsertedFields = new Set<number>();

    for (const field of envelope.fields) {
      if (field.inserted) {
        recipientsWithInsertedFields.add(field.recipientId);
      }
    }

    const editable = new Set<number>();

    for (const recipient of envelope.recipients) {
      if (
        recipient.role !== RecipientRole.CC &&
        recipient.role !== RecipientRole.VIEWER &&
        recipient.signingStatus !== SigningStatus.SIGNED &&
        !recipientsWithInsertedFields.has(recipient.id)
      ) {
        editable.add(recipient.id);
      }
    }

    return editable;
  }, [envelope.recipients, envelope.fields]);

  const renderedFieldsRef = useRef<{
    layer: Konva.Layer | null;
    snapshots: Map<string, RenderedFieldSnapshot>;
  }>({
    layer: null,
    snapshots: new Map(),
  });

  const localPageFields = useMemo(
    () =>
      editorFields.localFields.filter(
        (field) => field.page === pageNumber && field.envelopeItemId === currentEnvelopeItem?.id,
      ),
    [editorFields.localFields, pageNumber, currentEnvelopeItem?.id],
  );

  const isOnPage = (formId: string) => localPageFields.some((field) => field.formId === formId);

  // Debounced so overlaps aren't recomputed on every drag/resize tick. Overlaps
  // only occur within the same page and envelope item, so this page's fields suffice.
  const debouncedPageFields = useDebouncedValue(localPageFields, 300);

  const overlappingFieldFormIds = useMemo(() => {
    const formIds = new Set<string>();

    const pairs = getOverlappingFieldPairs(
      debouncedPageFields.map((field) => ({
        id: field.formId,
        envelopeItemId: field.envelopeItemId,
        page: field.page,
        positionX: field.positionX,
        positionY: field.positionY,
        width: field.width,
        height: field.height,
      })),
    );

    for (const pair of pairs) {
      formIds.add(pair.fieldA.id);
      formIds.add(pair.fieldB.id);
    }

    return formIds;
  }, [debouncedPageFields]);

  const overlappingFieldFormIdsRef = useLatestRef(overlappingFieldFormIds);
  const isTransformingRef = useLatestRef(isTransforming);

  /**
   * How strongly each field on this page is tinted to show which fields act together.
   * Hovering a grouped field highlights the rest of its group on this page, and the rest
   * of the selected field's group keeps a light tint.
   */
  const groupHighlightLevels = useMemo(() => {
    const levels = new Map<string, FieldGroupHighlightLevel>();

    const { selectedField } = editorFields;

    const hoveredGroupId = localPageFields.find((field) => field.formId === hoveredGroupedFieldFormId)?.groupId;

    for (const field of localPageFields) {
      if (!field.groupId) {
        continue;
      }

      if (field.groupId === hoveredGroupId && field.formId !== hoveredGroupedFieldFormId) {
        levels.set(field.formId, 'primary');
      } else if (field.groupId === selectedField?.groupId && field.formId !== selectedField.formId) {
        levels.set(field.formId, 'secondary');
      }
    }

    return levels;
  }, [hoveredGroupedFieldFormId, editorFields.selectedField, localPageFields]);

  // Read through a ref so the render path, which may run from a stale closure when the
  // stage is created, always paints the current highlight.
  const groupHighlightLevelsRef = useLatestRef(groupHighlightLevels);

  const handleResizeOrMove = (event: KonvaEventObject<Event>) => {
    const isDragEvent = event.type === 'dragend';

    const fieldGroup = event.target as Konva.Group;
    const fieldFormId = fieldGroup.id();

    // Konva mutates the group's position/scale during drag/transform, so force the next
    // reconcile to repaint this field even if clamping produces identical coordinates.
    renderedFieldsRef.current.snapshots.delete(fieldFormId);

    // Note: This values are scaled.
    const {
      width: fieldPixelWidth,
      height: fieldPixelHeight,
      x: fieldX,
      y: fieldY,
    } = fieldGroup.getClientRect({
      skipStroke: true,
      skipShadow: true,
    });

    const pageHeight = scaledViewport.height;
    const pageWidth = scaledViewport.width;

    const positionPercentX = (fieldX / pageWidth) * 100;
    const positionPercentY = (fieldY / pageHeight) * 100;

    const fieldPageWidth = (fieldPixelWidth / pageWidth) * 100;
    const fieldPageHeight = (fieldPixelHeight / pageHeight) * 100;

    const fieldUpdates: Partial<TLocalField> = {
      positionX: positionPercentX,
      positionY: positionPercentY,
    };

    // Do not update the width/height unless the field has actually been resized.
    // This is because our calculations will shift the width/height slightly
    // due to the way we convert between pixel and percentage.
    if (!isDragEvent) {
      fieldUpdates.width = fieldPageWidth;
      fieldUpdates.height = fieldPageHeight;
    }

    editorFields.updateFieldByFormId(fieldFormId, fieldUpdates);

    if (isDragEvent && !selection.isSelected(fieldGroup)) {
      selection.select('field', [fieldGroup]);
    }

    pageLayer.current?.batchDraw();
  };

  /**
   * The highlight is a child of the field group so it moves and resizes with
   * the field, and sits on top of the field's own rect (which is re-styled on
   * every render and would otherwise clobber a direct stroke change).
   */
  const syncOverlapHighlight = (fieldGroup: Konva.Group, isOverlapping: boolean, currentlyTransforming: boolean) => {
    const existingHighlight = fieldGroup.findOne('.field-overlap-highlight');

    // Skip while a field is actively being dragged/resized. The highlight is driven
    // by debounced field data, so it would lag behind and distort during the gesture.
    // It is repainted once the gesture settles (the effect re-runs on isTransforming).
    if (currentlyTransforming || !isOverlapping) {
      existingHighlight?.destroy();
      return;
    }

    const fieldRect = fieldGroup.findOne('.field-rect');

    if (!fieldRect) {
      return;
    }

    const highlightAttrs = {
      x: 0,
      y: 0,
      width: fieldRect.width(),
      height: fieldRect.height(),
      stroke: '#f59e0b',
      strokeWidth: 2,
      dash: [6, 4],
      cornerRadius: 2,
      strokeScaleEnabled: false,
      listening: false,
    } satisfies Partial<Konva.RectConfig>;

    if (existingHighlight instanceof Konva.Rect) {
      existingHighlight.setAttrs(highlightAttrs);
      existingHighlight.moveToTop();
      return;
    }

    const highlight = new Konva.Rect({
      name: 'field-overlap-highlight',
      ...highlightAttrs,
    });

    fieldGroup.add(highlight);
    highlight.moveToTop();
  };

  const getFieldRenderState = (field: TLocalField) => {
    const isMuted = fieldsVisibility === 'muted';
    const isEditable = !isMuted && editableRecipientIds.has(field.recipientId);
    const color: TRecipientColor = isMuted ? 'readOnly' : getRecipientColorKey(field.recipientId);

    return {
      isEditable,
      color,
    };
  };

  const unsafeRenderField = (field: TLocalField, existingFieldGroup?: Konva.Group) => {
    if (!pageLayer.current) {
      return;
    }

    const { isEditable, color } = getFieldRenderState(field);

    const { fieldGroup } = renderField({
      scale,
      pageLayer: pageLayer.current,
      field: {
        renderId: field.formId,
        ...field,
        customText: '',
        inserted: false,
        fieldMeta: field.fieldMeta,
      },
      translations: fieldTranslations,
      pageWidth: unscaledViewport.width,
      pageHeight: unscaledViewport.height,
      color,
      editable: isEditable,
      mode: 'edit',
      existingFieldGroup,
    });

    syncOverlapHighlight(fieldGroup, overlappingFieldFormIdsRef.current.has(field.formId), isTransformingRef.current);

    syncFieldGroupHighlight(fieldGroup, groupHighlightLevelsRef.current.get(field.formId) ?? null, {
      isAnimated: false,
    });

    renderedFieldsRef.current.snapshots.set(field.formId, {
      field,
      isEditable,
      color,
      translations: fieldTranslations,
    });

    if (!isEditable) {
      return;
    }

    fieldGroup.off('click');
    fieldGroup.off('transformend');
    fieldGroup.off('dragend');

    fieldGroup.on('click', (event) => {
      pending.clearPending();

      if (event.evt.shiftKey) {
        selection.toggle('field', fieldGroup);
      } else {
        selection.select('field', [fieldGroup]);
      }

      pageLayer.current?.batchDraw();
    });

    fieldGroup.on('transformend', handleResizeOrMove);
    fieldGroup.on('dragend', handleResizeOrMove);
  };

  const renderFieldOnLayer = (field: TLocalField, existingFieldGroup?: Konva.Group) => {
    try {
      unsafeRenderField(field, existingFieldGroup);
    } catch (err) {
      console.error(err);

      analytics.captureException(err, {
        source: 'editor',
        location: 'envelope_page_render',
        envelopeId: envelope.id,
      });

      setRenderError(true);
    }
  };

  const renderAll = () => {
    renderedFieldsRef.current = {
      layer: pageLayer.current,
      snapshots: new Map(),
    };

    for (const field of localPageFields) {
      renderFieldOnLayer(field);
    }
  };

  const selectInBox = (box: EnvelopeCanvasBox) => {
    const currentStage = stage.current;

    if (!currentStage) {
      return;
    }

    if (fieldsVisibility !== 'visible') {
      return;
    }

    const groupsInBox = findEnvelopeCanvasGroupsInBox(currentStage, ENVELOPE_CANVAS_GROUP_NAMES.field, box);

    selection.select('field', groupsInBox);

    const unscaledBoxWidth = box.width / scale;
    const unscaledBoxHeight = box.height / scale;

    if (
      groupsInBox.length === 0 &&
      unscaledBoxWidth > MIN_FIELD_WIDTH_PX &&
      unscaledBoxHeight > MIN_FIELD_HEIGHT_PX &&
      editorFields.selectedRecipient &&
      editableRecipientIds.has(editorFields.selectedRecipient.id)
    ) {
      pending.setPendingFromBox(box);
    }
  };

  const createFromPending = (type: FieldType) => {
    const box = pending.getPendingBox();

    pending.clearPending();

    if (!box || !currentEnvelopeItem || !editorFields.selectedRecipient) {
      return;
    }

    editorFields.addField({
      envelopeItemId: currentEnvelopeItem.id,
      page: pageNumber,
      type,
      positionX: box.positionX,
      positionY: box.positionY,
      width: box.width,
      height: box.height,
      recipientId: editorFields.selectedRecipient.id,
      fieldMeta: structuredClone(FIELD_META_DEFAULT_VALUES[type]),
    });
  };

  useEffect(() => {
    const layer = pageLayer.current;

    if (!layer || !stage.current) {
      return;
    }

    if (renderedFieldsRef.current.layer !== layer) {
      renderedFieldsRef.current = {
        layer,
        snapshots: new Map(),
      };
    }

    const hasChanged = reconcileEnvelopeCanvasGroups({
      layer,
      groupName: ENVELOPE_CANVAS_GROUP_NAMES.field,
      items: localPageFields,
      getRenderId: (field) => field.formId,
      shouldRender: (field, existingGroup) => {
        const prev = renderedFieldsRef.current.snapshots.get(field.formId);

        if (!prev || existingGroup.scaleX() !== 1 || existingGroup.scaleY() !== 1) {
          return true;
        }

        const { isEditable, color } = getFieldRenderState(field);

        return (
          prev.isEditable !== isEditable ||
          prev.color !== color ||
          prev.translations !== fieldTranslations ||
          hasFieldRenderChanged(prev.field, field)
        );
      },
      onRemove: (formId) => {
        renderedFieldsRef.current.snapshots.delete(formId);
      },
      render: renderFieldOnLayer,
    });

    if (!hasChanged) {
      return;
    }

    applyPageItemsVisibility();

    selection.refreshTransformer();

    layer.batchDraw();
  }, [localPageFields, fieldsVisibility, editableRecipientIds, fieldTranslations, getRecipientColorKey]);

  useEffect(() => {
    const layer = pageLayer.current;

    if (!layer || !stage.current) {
      return;
    }

    const liveSelectedGroups = getLiveEnvelopeCanvasGroups(selectedGroups, isOnPage);

    if (liveSelectedGroups.length !== selectedGroups.length) {
      selection.select('field', liveSelectedGroups);
    }

    syncEditorSelectionToCanvas({
      layer,
      kind: 'field',
      editorFormId: editorFields.selectedField?.formId ?? null,
      isOnPage,
      selectedGroups,
      select: selection.select,
      clear: selection.clear,
    });

    selection.refreshTransformer();

    layer.batchDraw();
  }, [localPageFields, selectedGroups, editorFields.selectedField?.formId]);

  useEffect(() => {
    const layer = pageLayer.current;

    if (!layer || !stage.current) {
      return;
    }

    const groupsById = getEnvelopeCanvasGroupsById(layer, ENVELOPE_CANVAS_GROUP_NAMES.field);

    for (const [formId, fieldGroup] of groupsById) {
      syncOverlapHighlight(fieldGroup, overlappingFieldFormIds.has(formId), isTransforming);
    }

    layer.batchDraw();
  }, [overlappingFieldFormIds, isTransforming, localPageFields]);

  /**
   * Highlights don't change the field data, so sync them directly whenever they change.
   * Full re-renders pick them up through the render path.
   */
  useEffect(() => {
    const layer = pageLayer.current;

    if (!layer) {
      return;
    }

    const groupsById = getEnvelopeCanvasGroupsById(layer, ENVELOPE_CANVAS_GROUP_NAMES.field);

    for (const field of localPageFields) {
      const fieldGroup = groupsById.get(field.formId);

      if (fieldGroup) {
        syncFieldGroupHighlight(fieldGroup, groupHighlightLevels.get(field.formId) ?? null);
      }
    }

    layer.batchDraw();
  }, [groupHighlightLevels, localPageFields]);

  // Otherwise the transformer and floating toolbars would remain anchored to hidden fields.
  useEffect(() => {
    if (fieldsVisibility !== 'visible' && (selectedGroups.length > 0 || pending.pendingCreation)) {
      pending.clearPending();
      selection.clear();
      pageLayer.current?.batchDraw();
    }
  }, [fieldsVisibility, selectedGroups, pending.pendingCreation]);

  const getSelectedFields = () =>
    selectedGroups.map((group) => editorFields.getFieldByFormId(group.id())).filter((field) => field !== undefined);

  const deleteSelected = () => {
    editorFields.removeFieldsByFormId(selectedGroups.map((group) => group.id()));

    selection.clear();
  };

  const duplicateSelected = () => {
    for (const field of getSelectedFields()) {
      editorFields.duplicateField(field);
    }
  };

  const duplicateSelectedOnAllPages = () => {
    for (const field of getSelectedFields()) {
      editorFields.duplicateFieldToAllPages(field);
    }

    selection.clear();
  };

  const changeSelectedRecipient = (recipientId: number) => {
    const fieldsToUpdate = getSelectedFields().filter((field) => field.recipientId !== recipientId);

    editorFields.updateFieldsByFormId(
      fieldsToUpdate.map((field) => ({ formId: field.formId, updates: { recipientId, id: undefined } })),
    );
  };

  const changeSelectedType = (type: FieldType) => {
    const fieldsToUpdate = getSelectedFields().filter((field) => field.type !== type);

    editorFields.updateFieldsByFormId(
      fieldsToUpdate.map((field) => ({
        formId: field.formId,
        updates: { type, fieldMeta: structuredClone(FIELD_META_DEFAULT_VALUES[type]), id: undefined },
      })),
    );
  };

  return {
    localPageFields,
    renderAll,
    selectInBox,
    setHoveredGroupedFieldFormId,
    pendingCreation: pending.pendingCreation,
    createFromPending,
    clearPending: pending.clearPending,
    deleteSelected,
    duplicateSelected,
    duplicateSelectedOnAllPages,
    changeSelectedRecipient,
    changeSelectedType,
  };
};
