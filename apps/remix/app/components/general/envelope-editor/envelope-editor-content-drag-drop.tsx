import { getBoundingClientRect } from '@documenso/lib/client-only/get-bounding-client-rect';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import {
  CONTENT_HIGHLIGHT_META_DEFAULT_VALUES,
  CONTENT_IMAGE_META_DEFAULT_VALUES,
  CONTENT_LINE_META_DEFAULT_VALUES,
  CONTENT_SHAPE_META_DEFAULT_VALUES_BY_SHAPE,
  CONTENT_TEXT_META_DEFAULT_VALUES,
  CONTENT_TYPE_DATA_CONTENT_TYPE,
  EnvelopeContentShapeType,
  EnvelopeContentType,
  type TEnvelopeContentMeta,
} from '@documenso/lib/types/envelope-content-meta';
import { CONTENT_IMAGE_DEFAULT_SIZE } from '@documenso/lib/universal/content-renderer/content-image-box';
import { canContentBeChanged } from '@documenso/lib/utils/envelope';
import { resolveEnvelopeContentLimits } from '@documenso/lib/utils/envelope-content';
import { Alert, AlertDescription } from '@documenso/ui/primitives/alert';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { DocumentStatus } from '@prisma/client';
import type { LucideIcon } from 'lucide-react';
import { HighlighterIcon, ImageIcon, ScanLineIcon, SquareIcon, TextIcon } from 'lucide-react';
import { match } from 'ts-pattern';

import {
  DEFAULT_PLACEMENT_HEIGHT_PX,
  DEFAULT_PLACEMENT_WIDTH_PX,
  EnvelopeEditorPaletteButton,
  type PlacementBounds,
  type PlacementLocation,
} from './envelope-editor-item-placement';

export type ContentDragDropItem = {
  key: string;
  type: EnvelopeContentType;
  shape?: EnvelopeContentShapeType;
  icon: LucideIcon;
  name: MessageDescriptor;
};

export const contentButtonList: ContentDragDropItem[] = [
  {
    key: EnvelopeContentType.TEXT,
    type: EnvelopeContentType.TEXT,
    icon: TextIcon,
    name: msg`Text`,
  },
  {
    key: EnvelopeContentType.LINE,
    type: EnvelopeContentType.LINE,
    icon: ScanLineIcon,
    name: msg`Line`,
  },
  {
    key: `${EnvelopeContentType.SHAPE}:${EnvelopeContentShapeType.RECTANGLE}`,
    type: EnvelopeContentType.SHAPE,
    shape: EnvelopeContentShapeType.RECTANGLE,
    icon: SquareIcon,
    name: msg`Rectangle`,
  },
  {
    key: EnvelopeContentType.HIGHLIGHT,
    type: EnvelopeContentType.HIGHLIGHT,
    icon: HighlighterIcon,
    name: msg`Highlight`,
  },
  {
    key: EnvelopeContentType.IMAGE,
    type: EnvelopeContentType.IMAGE,
    icon: ImageIcon,
    name: msg`Image`,
  },
];

type EnvelopeEditorContentDragDropProps = {
  selectedContent: ContentDragDropItem | null;
  onContentSelect: (item: ContentDragDropItem) => void;
  onPick: () => void;
};

export const EnvelopeEditorContentDragDrop = ({
  selectedContent,
  onContentSelect,
  onPick,
}: EnvelopeEditorContentDragDropProps) => {
  const { envelope, editorContents } = useCurrentEnvelopeEditor();
  const organisation = useCurrentOrganisation();

  const { t } = useLingui();

  const contentLimits = resolveEnvelopeContentLimits(
    editorContents.localContents.map((content) => content.contentMeta.type),
    organisation.organisationClaim,
  );

  if (!canContentBeChanged(envelope)) {
    return (
      <Alert variant="warning">
        <AlertDescription className="text-sm">
          {match(envelope.status)
            .with(DocumentStatus.COMPLETED, () => (
              <Trans>This document has been completed, so its content can no longer be changed.</Trans>
            ))
            .with(DocumentStatus.REJECTED, () => (
              <Trans>This document has been rejected, so its content can no longer be changed.</Trans>
            ))
            .otherwise(() => (
              <Trans>Content cannot be changed because the document has already been sent.</Trans>
            ))}
        </AlertDescription>
      </Alert>
    );
  }

  // Only adding is blocked: existing contents stay editable and removable so an
  // envelope which went over its plan limit can be brought back down.
  if (contentLimits.isContentLimitReached || contentLimits.isImageLimitReached) {
    return (
      <Alert variant="warning" data-testid="content-limit-reached-alert">
        <AlertDescription className="text-sm">
          {contentLimits.isContentLimitReached ? (
            <Plural
              value={contentLimits.contentLimit}
              one="This envelope cannot have more than # content. Remove some, or contact support if you need more."
              other="This envelope cannot have more than # contents. Remove some, or contact support if you need more."
            />
          ) : (
            <Plural
              value={contentLimits.imageLimit}
              one="This envelope cannot have more than # image content. Remove some, or contact support if you need more."
              other="This envelope cannot have more than # image contents. Remove some, or contact support if you need more."
            />
          )}
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {contentButtonList.map((content) => (
        <EnvelopeEditorPaletteButton
          key={content.key}
          isSelected={selectedContent?.key === content.key}
          onSelect={() => onContentSelect(content)}
          onPick={onPick}
        >
          <p className="flex items-center justify-center gap-x-1.5 font-normal font-noto text-muted-foreground text-sm group-data-[selected]:text-foreground">
            <content.icon className="h-4 w-4" />
            {t(content.name)}
          </p>
        </EnvelopeEditorPaletteButton>
      ))}
    </div>
  );
};

// Image contents preview at their page relative default size so the preview
// matches the box which gets created.
export const resolveContentDragBounds = (item: ContentDragDropItem, $page: Element | null): PlacementBounds => {
  if ($page && CONTENT_TYPE_DATA_CONTENT_TYPE[item.type] !== undefined) {
    const { width, height } = getBoundingClientRect($page);

    return {
      width: (width * CONTENT_IMAGE_DEFAULT_SIZE.width) / 100,
      height: (height * CONTENT_IMAGE_DEFAULT_SIZE.height) / 100,
    };
  }

  return {
    width: DEFAULT_PLACEMENT_WIDTH_PX,
    height: DEFAULT_PLACEMENT_HEIGHT_PX,
  };
};

type BuildContentMetaOptions = PlacementLocation & {
  item: ContentDragDropItem;
};

export const buildContentMeta = ({
  item,
  page,
  positionX,
  positionY,
  width,
  height,
}: BuildContentMetaOptions): TEnvelopeContentMeta => {
  const { type } = item;

  return match(type)
    .with(EnvelopeContentType.LINE, () => ({
      ...structuredClone(CONTENT_LINE_META_DEFAULT_VALUES),
      page,
      x1: positionX,
      x2: positionX + width,
      y1: positionY + height / 2,
      y2: positionY + height / 2,
    }))
    .with(EnvelopeContentType.IMAGE, () => ({
      ...structuredClone(CONTENT_IMAGE_META_DEFAULT_VALUES),
      page,
      // A fixed page relative default size, so whether the author has resized
      // the box can be told when an image is attached.
      positionX: positionX + width / 2 - CONTENT_IMAGE_DEFAULT_SIZE.width / 2,
      positionY: positionY + height / 2 - CONTENT_IMAGE_DEFAULT_SIZE.height / 2,
      ...CONTENT_IMAGE_DEFAULT_SIZE,
    }))
    .with(EnvelopeContentType.SHAPE, () => ({
      ...structuredClone(CONTENT_SHAPE_META_DEFAULT_VALUES_BY_SHAPE[item.shape ?? EnvelopeContentShapeType.RECTANGLE]),
      page,
      positionX,
      positionY,
      width,
      height,
    }))
    .with(EnvelopeContentType.TEXT, () => ({
      ...structuredClone(CONTENT_TEXT_META_DEFAULT_VALUES),
      text: '',
      page,
      positionX,
      positionY,
      width,
      height,
    }))
    .with(EnvelopeContentType.HIGHLIGHT, () => ({
      ...structuredClone(CONTENT_HIGHLIGHT_META_DEFAULT_VALUES),
      page,
      positionX,
      positionY,
      width,
      height,
    }))
    .exhaustive();
};
