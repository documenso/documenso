import Konva from 'konva';

import type { EnvelopeCanvasSelectionKind } from './envelope-canvas-types';

type ReconcileEnvelopeCanvasGroupsOptions<T> = {
  layer: Konva.Layer;

  groupName: string;

  items: T[];
  getRenderId: (item: T) => string;
  shouldRender?: (item: T, existingGroup: Konva.Group) => boolean;
  onRemove?: (renderId: string) => void;
  render: (item: T, existingGroup?: Konva.Group) => void;
};

export const getEnvelopeCanvasGroupsById = (layer: Konva.Layer, groupName: string) => {
  const groupsById = new Map<string, Konva.Group>();

  for (const child of layer.getChildren()) {
    if (child instanceof Konva.Group && child.name() === groupName) {
      groupsById.set(child.id(), child);
    }
  }

  return groupsById;
};

export const reconcileEnvelopeCanvasGroups = <T>({
  layer,
  groupName,
  items,
  getRenderId,
  shouldRender,
  onRemove,
  render,
}: ReconcileEnvelopeCanvasGroupsOptions<T>) => {
  const existingGroupsById = getEnvelopeCanvasGroupsById(layer, groupName);
  const renderIds = new Set(items.map(getRenderId));

  let hasChanged = false;

  for (const [id, group] of existingGroupsById) {
    if (!renderIds.has(id)) {
      group.destroy();
      onRemove?.(id);
      hasChanged = true;
    }
  }

  for (const item of items) {
    const existingGroup = existingGroupsById.get(getRenderId(item));

    if (existingGroup && shouldRender && !shouldRender(item, existingGroup)) {
      continue;
    }

    render(item, existingGroup);
    hasChanged = true;
  }

  return hasChanged;
};

export const getLiveEnvelopeCanvasGroups = (groups: Konva.Group[], isOnPage: (renderId: string) => boolean) => {
  return groups.filter((group) => Boolean(group.getStage()) && Boolean(group.getParent()) && isOnPage(group.id()));
};

type SyncEditorSelectionToCanvasOptions = {
  layer: Konva.Layer;
  kind: EnvelopeCanvasSelectionKind;

  editorFormId: string | null;
  isOnPage: (renderId: string) => boolean;

  selectedGroups: Konva.Group[];

  select: (kind: EnvelopeCanvasSelectionKind, nodes: Konva.Node[]) => void;
  clear: () => void;
};

/**
 * Creating an item marks it as selected within the editor, so this makes a
 * newly placed item show its transformer immediately without a second click.
 *
 * Must run after the groups have been rendered so the item's group exists.
 */
export const syncEditorSelectionToCanvas = ({
  layer,
  kind,
  editorFormId,
  isOnPage,
  selectedGroups,
  select,
  clear,
}: SyncEditorSelectionToCanvasOptions) => {
  const isSingleSelection = selectedGroups.length === 1;

  if (editorFormId && isOnPage(editorFormId)) {
    const isAlreadySelected = isSingleSelection && selectedGroups[0].id() === editorFormId;

    if (isAlreadySelected) {
      return;
    }

    const groupToSelect = layer
      .getChildren()
      .find((node): node is Konva.Group => node instanceof Konva.Group && node.id() === editorFormId);

    if (groupToSelect) {
      select(kind, [groupToSelect]);
    }

    return;
  }

  if (editorFormId === null && isSingleSelection) {
    clear();
  }
};
