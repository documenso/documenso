import { getBoundingClientRect } from '@documenso/lib/client-only/get-bounding-client-rect';
import { useDocumentElement } from '@documenso/lib/client-only/hooks/use-document-element';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { PDF_VIEWER_CONTENT_SELECTOR, PDF_VIEWER_PAGE_SELECTOR } from '@documenso/lib/constants/pdf-viewer';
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
import { getRecipientColorStyles } from '@documenso/ui/lib/recipient-colors';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription } from '@documenso/ui/primitives/alert';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { DocumentStatus } from '@prisma/client';
import type { LucideIcon } from 'lucide-react';
import { HighlighterIcon, ImageIcon, ScanLineIcon, SquareIcon, TextIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { match } from 'ts-pattern';

const MIN_HEIGHT_PX = 12;
const MIN_WIDTH_PX = 36;

const DEFAULT_HEIGHT_PX = MIN_HEIGHT_PX * 2.5;
const DEFAULT_WIDTH_PX = MIN_WIDTH_PX * 2.5;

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
        <button
          key={content.key}
          type="button"
          onClick={() => {
            onContentSelect(content);
            onPick();
          }}
          onMouseDown={(event) => {
            if (event.button === 0) {
              onContentSelect(content);
            }
          }}
          onMouseUp={(event) => event.stopPropagation()}
          data-selected={selectedContent?.key === content.key ? true : undefined}
          className="group flex h-10 cursor-pointer items-center justify-center rounded-lg border border-border px-4 transition-colors md:h-12"
        >
          <p className="flex items-center justify-center gap-x-1.5 font-normal font-noto text-muted-foreground text-sm group-data-[selected]:text-foreground">
            <content.icon className="h-4 w-4" />
            {t(content.name)}
          </p>
        </button>
      ))}
    </div>
  );
};

type EnvelopeEditorContentPlacementProps = {
  selectedContent: ContentDragDropItem;
  selectedEnvelopeItemId: string;
  onFinish: () => void;
};

export const EnvelopeEditorContentPlacement = ({
  selectedContent,
  selectedEnvelopeItemId,
  onFinish,
}: EnvelopeEditorContentPlacementProps) => {
  const { editorContents } = useCurrentEnvelopeEditor();
  const { t } = useLingui();
  const { getPage, isWithinPageBounds } = useDocumentElement();
  const [coords, setCoords] = useState({ x: 0, y: 0, width: DEFAULT_WIDTH_PX, height: DEFAULT_HEIGHT_PX });
  const [isContentWithinBounds, setIsContentWithinBounds] = useState(false);

  const onMouseMove = useCallback(
    (event: MouseEvent) => {
      const $page = getPage(event, PDF_VIEWER_PAGE_SELECTOR);
      const bounds = resolveDragBounds(selectedContent, $page);

      setIsContentWithinBounds(isWithinPageBounds(event, PDF_VIEWER_PAGE_SELECTOR, bounds.width, bounds.height));
      setCoords({
        x: event.clientX - bounds.width / 2,
        y: event.clientY - bounds.height / 2,
        ...bounds,
      });
    },
    [getPage, isWithinPageBounds, selectedContent],
  );

  const onMouseUp = useCallback(
    (event: MouseEvent) => {
      if (event.button !== 0) {
        return;
      }

      const $page =
        event.target instanceof Element && event.target.closest(PDF_VIEWER_CONTENT_SELECTOR)
          ? getPage(event, PDF_VIEWER_PAGE_SELECTOR)
          : null;

      if (!$page) {
        onFinish();
        return;
      }

      const bounds = resolveDragBounds(selectedContent, $page);

      if (!isWithinPageBounds(event, PDF_VIEWER_PAGE_SELECTOR, bounds.width, bounds.height)) {
        onFinish();
        return;
      }

      const { top, left, height, width } = getBoundingClientRect($page);

      const pageNumber = parseInt($page.getAttribute('data-page-number') ?? '1', 10);

      let pageX = ((event.pageX - left) / width) * 100;
      let pageY = ((event.pageY - top) / height) * 100;

      const contentPageWidth = (bounds.width / width) * 100;
      const contentPageHeight = (bounds.height / height) * 100;

      pageX -= contentPageWidth / 2;
      pageY -= contentPageHeight / 2;

      editorContents.addContent({
        envelopeItemId: selectedEnvelopeItemId,
        contentMeta: buildContentMeta({
          item: selectedContent,
          page: pageNumber,
          positionX: pageX,
          positionY: pageY,
          width: contentPageWidth,
          height: contentPageHeight,
        }),
      });

      onFinish();
    },
    [getPage, isWithinPageBounds, selectedContent, selectedEnvelopeItemId, onFinish, editorContents],
  );

  useEffect(() => {
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [onMouseMove, onMouseUp]);

  return createPortal(
    <div
      className={cn(
        'pointer-events-none fixed z-50 flex cursor-pointer flex-col items-center justify-center rounded-[2px] bg-white font-noto text-muted-foreground ring-2 transition duration-200 [container-type:size] dark:text-muted [@media(pointer:coarse)]:hidden',
        getRecipientColorStyles('green').base,
        {
          '-rotate-6 scale-90 opacity-50 dark:bg-black/20': !isContentWithinBounds,
          'dark:text-black/60': isContentWithinBounds,
        },
      )}
      style={{
        top: coords.y,
        left: coords.x,
        height: coords.height,
        width: coords.width,
      }}
    >
      <span className="text-[clamp(0.425rem,25cqw,0.825rem)]">{t(selectedContent.name)}</span>
    </div>,
    document.body,
  );
};

type BuildContentMetaOptions = {
  item: ContentDragDropItem;
  page: number;
  positionX: number;
  positionY: number;
  width: number;
  height: number;
};

// Image contents preview at their page relative default size so the preview
// matches the box which gets created.
const resolveDragBounds = (item: ContentDragDropItem, $page: Element | null) => {
  if ($page && CONTENT_TYPE_DATA_CONTENT_TYPE[item.type] !== undefined) {
    const { width, height } = getBoundingClientRect($page);

    return {
      width: (width * CONTENT_IMAGE_DEFAULT_SIZE.width) / 100,
      height: (height * CONTENT_IMAGE_DEFAULT_SIZE.height) / 100,
    };
  }

  return {
    width: DEFAULT_WIDTH_PX,
    height: DEFAULT_HEIGHT_PX,
  };
};

const buildContentMeta = ({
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
