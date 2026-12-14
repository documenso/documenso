import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import type { ImageLoadingState, PageRenderData } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { PDF_VIEWER_PAGE_CLASSNAME } from '@documenso/lib/constants/pdf-viewer';
import { cn } from '@documenso/ui/lib/utils';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import pMap from 'p-map';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfjsWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import type React from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { ScrollTarget } from '../virtual-list/use-virtual-list';
import { useVirtualList } from '../virtual-list/use-virtual-list';
import { PdfViewerPageImage } from './pdf-viewer-page-image';
import { PdfViewerErrorState, PdfViewerLoadingState } from './pdf-viewer-states';
import { useScrollToPage } from './use-scroll-to-page';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

type PageMeta = {
  width: number;
  height: number;
};

type CachedPdfDocument = {
  pdf: pdfjsLib.PDFDocumentProxy;
  pages: PageMeta[];
};

type LoadedPdfDocument = CachedPdfDocument & {
  key: number;
};

type LoadingState = 'loading' | 'loaded' | 'error';

const LOW_RENDER_RESOLUTION = 1;
const HIGH_RENDER_RESOLUTION = 2;
const IDLE_RENDER_DELAY = 200;
const MAX_CACHED_PDF_DOCUMENTS = 5;

const canvasToObjectUrl = (canvas: HTMLCanvasElement) =>
  new Promise<string>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode PDF page image'));
        return;
      }

      resolve(URL.createObjectURL(blob));
    }, 'image/jpeg');
  });

// 32px for the page number text and margins (my-2 = 8px * 2 + ~16px text) plus 2px
// so the page outline ring (drawn outside the page box) does not touch neighbouring items.
const PAGE_ITEM_EXTRA_HEIGHT = 34;

export type PDFViewerProps = {
  className?: string;

  /**
   * The PDF data to render.
   *
   * If it's a URL, it will be fetched and rendered.
   *
   * If null will render an empty state.
   */
  data: Uint8Array | string | null;

  /**
   * Ref to the scrollable parent container that handles scrolling.
   *
   * This must point to an element with `overflow-y: auto` or `overflow-y: scroll`
   * that is an ancestor of this component, or `'window'` to use the browser
   * window as the scroll container.
   */
  scrollParentRef: ScrollTarget;

  onDocumentLoad?: () => void;

  /**
   * Values above 1 can overflow the container horizontally, so the scroll
   * parent should allow horizontal scrolling.
   */
  zoom?: number;

  maxPageWidth?: number;

  /**
   * Additional component to render next to the image, such as a Konva canvas
   * for rendering fields.
   */
  customPageRenderer?: React.FunctionComponent<{ pageData: PageRenderData }>;
} & React.HTMLAttributes<HTMLDivElement>;

export default function PDFViewer({
  className,
  data,
  scrollParentRef,
  onDocumentLoad,
  zoom = 1,
  maxPageWidth,
  customPageRenderer,
  ...props
}: PDFViewerProps) {
  const { t } = useLingui();
  const { toast } = useToast();
  const analytics = useAnalytics();

  const $el = useRef<HTMLDivElement>(null);

  const [loadingState, setLoadingState] = useState<LoadingState>('loading');
  const [loadedDocument, setLoadedDocument] = useState<LoadedPdfDocument | null>(null);

  const pdfCacheRef = useRef(new Map<string, CachedPdfDocument>());
  const uncachedPdfRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const nextDocumentKeyRef = useRef(0);

  useEffect(() => {
    return () => {
      for (const cached of pdfCacheRef.current.values()) {
        void cached.pdf.destroy();
      }

      pdfCacheRef.current.clear();

      if (uncachedPdfRef.current) {
        void uncachedPdfRef.current.destroy();
        uncachedPdfRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!data) {
      return;
    }

    if (typeof data === 'string') {
      const cached = pdfCacheRef.current.get(data);

      if (cached) {
        // Refresh LRU order so recently viewed files stay cached.
        pdfCacheRef.current.delete(data);
        pdfCacheRef.current.set(data, cached);

        nextDocumentKeyRef.current += 1;
        setLoadedDocument({
          key: nextDocumentKeyRef.current,
          pdf: cached.pdf,
          pages: cached.pages,
        });
        setLoadingState('loaded');

        return;
      }
    }

    let isCancelled = false;

    const fetchMetadata = async () => {
      try {
        setLoadingState('loading');
        setLoadedDocument(null);

        if (isCancelled) {
          return;
        }

        let result: Uint8Array | null = typeof data === 'string' ? null : new Uint8Array(data);

        if (typeof data === 'string') {
          const response = await fetch(data);

          if (!response.ok) {
            throw new Error(`Failed to fetch PDF data: ${response.status}`);
          }

          result = new Uint8Array(await response.arrayBuffer());
        }

        if (isCancelled) {
          return;
        }

        const loadedPdf = await pdfjsLib.getDocument({ data: result!, cMapUrl: '/static/cmaps/' }).promise;

        if (isCancelled) {
          await loadedPdf.destroy();
          return;
        }

        // Fetch the pages
        const pages = await pMap(Array.from({ length: loadedPdf.numPages }), async (_, pageIndex) => {
          const page = await loadedPdf.getPage(pageIndex + 1);
          const viewport = page.getViewport({ scale: 1 });

          return {
            width: viewport.width,
            height: viewport.height,
          };
        });

        if (isCancelled) {
          await loadedPdf.destroy();
          return;
        }

        if (typeof data === 'string') {
          const existing = pdfCacheRef.current.get(data);

          if (existing) {
            void existing.pdf.destroy();
            pdfCacheRef.current.delete(data);
          }

          pdfCacheRef.current.set(data, { pdf: loadedPdf, pages });

          if (pdfCacheRef.current.size > MAX_CACHED_PDF_DOCUMENTS) {
            const oldestKey = pdfCacheRef.current.keys().next().value;

            if (oldestKey !== undefined) {
              const oldest = pdfCacheRef.current.get(oldestKey);
              pdfCacheRef.current.delete(oldestKey);
              void oldest?.pdf.destroy();
            }
          }
        } else {
          if (uncachedPdfRef.current) {
            await uncachedPdfRef.current.destroy();
          }

          // eslint-disable-next-line require-atomic-updates
          uncachedPdfRef.current = loadedPdf;
        }

        nextDocumentKeyRef.current += 1;
        setLoadedDocument({
          key: nextDocumentKeyRef.current,
          pdf: loadedPdf,
          pages,
        });

        setLoadingState('loaded');
      } catch (err) {
        if (isCancelled) {
          return;
        }

        console.error(err);
        setLoadingState('error');

        analytics.captureException(err, {
          source: 'pdf_viewer',
          location: 'pdf_load',
        });

        toast({
          title: t`Error`,
          description: t`An error occurred while loading the document.`,
          variant: 'destructive',
        });
      }
    };

    void fetchMetadata();

    return () => {
      isCancelled = true;
    };
  }, [data]);

  // Notify when document is loaded
  useEffect(() => {
    if (loadingState === 'loaded' && loadedDocument && onDocumentLoad) {
      onDocumentLoad();
    }
  }, [loadingState, loadedDocument?.key, onDocumentLoad]);

  const isLoading = loadingState === 'loading';
  const hasError = loadingState === 'error';

  if (!data) {
    return (
      <div ref={$el} className={cn('h-full w-full', className)} {...props}>
        <p className="py-32 text-center text-muted-foreground text-sm">
          <Trans>No document found</Trans>
        </p>
      </div>
    );
  }

  return (
    <div ref={$el} className={cn('h-full w-full', className)} {...props}>
      {/* Loading State */}
      {isLoading && <PdfViewerLoadingState />}

      {/* Error State */}
      {hasError && <PdfViewerErrorState />}

      {/* Loaded State */}
      {loadingState === 'loaded' && loadedDocument && loadedDocument.pages.length > 0 && (
        <VirtualizedPageList
          key={loadedDocument.key}
          scrollParentRef={scrollParentRef}
          constraintRef={$el}
          numPages={loadedDocument.pages.length}
          pages={loadedDocument.pages}
          pdf={loadedDocument.pdf}
          zoom={zoom}
          maxPageWidth={maxPageWidth}
          customPageRenderer={customPageRenderer}
        />
      )}
    </div>
  );
}

type VirtualizedPageListProps = {
  scrollParentRef: ScrollTarget;
  constraintRef: React.RefObject<HTMLDivElement | null>;
  pages: PageMeta[];
  numPages: number;
  pdf: pdfjsLib.PDFDocumentProxy;
  zoom: number;
  maxPageWidth?: number;
  customPageRenderer?: React.FunctionComponent<{ pageData: PageRenderData }>;
};

const VirtualizedPageList = ({
  scrollParentRef,
  constraintRef,
  pages,
  numPages,
  pdf,
  zoom,
  maxPageWidth,
  customPageRenderer,
}: VirtualizedPageListProps) => {
  const contentRef = useRef<HTMLDivElement>(null);

  const { virtualItems, totalSize, constraintWidth, scrollToItem } = useVirtualList({
    scrollRef: scrollParentRef,
    constraintRef,
    contentRef,
    itemCount: numPages,
    itemSize: (index, width) => getPageItemSize(pages[index], getDisplayWidth(width, zoom, maxPageWidth)),
    overscan: 5,
  });

  const displayWidth = getDisplayWidth(constraintWidth, zoom, maxPageWidth);

  useScrollToPage(contentRef, scrollToItem);

  const previousDisplayWidthRef = useRef(displayWidth);

  // Keeps the viewport's center point stable across zoom, otherwise zooming
  // anchors to the top left of the content.
  useLayoutEffect(() => {
    const previousDisplayWidth = previousDisplayWidthRef.current;
    previousDisplayWidthRef.current = displayWidth;

    if (previousDisplayWidth === displayWidth || previousDisplayWidth === 0 || displayWidth === 0) {
      return;
    }

    const contentEl = contentRef.current;
    const scrollEl = scrollParentRef === 'window' ? document.scrollingElement : scrollParentRef.current;

    if (!contentEl || !scrollEl) {
      return;
    }

    const viewportHeight = scrollParentRef === 'window' ? window.innerHeight : scrollEl.clientHeight;

    // Only depends on the content above the page list, which is unaffected by zoom.
    const contentOffsetTop =
      contentEl.getBoundingClientRect().top -
      (scrollParentRef === 'window' ? 0 : scrollEl.getBoundingClientRect().top) +
      scrollEl.scrollTop;

    const oldMetrics = computePageMetrics(pages, previousDisplayWidth);
    const newMetrics = computePageMetrics(pages, displayWidth);

    const oldCenterY = Math.min(
      Math.max(0, scrollEl.scrollTop + viewportHeight / 2 - contentOffsetTop),
      oldMetrics.totalSize,
    );

    let pageIndex = 0;

    for (let i = 0; i < pages.length; i += 1) {
      if (oldMetrics.offsets[i] <= oldCenterY) {
        pageIndex = i;
      } else {
        break;
      }
    }

    const pageFraction =
      oldMetrics.sizes[pageIndex] > 0 ? (oldCenterY - oldMetrics.offsets[pageIndex]) / oldMetrics.sizes[pageIndex] : 0;

    const newCenterY = newMetrics.offsets[pageIndex] + pageFraction * newMetrics.sizes[pageIndex];

    scrollEl.scrollTop = Math.max(0, newCenterY + contentOffsetTop - viewportHeight / 2);
    scrollEl.scrollLeft = Math.max(0, (scrollEl.scrollWidth - scrollEl.clientWidth) / 2);
  }, [displayWidth, pages, scrollParentRef]);

  return (
    <div
      ref={contentRef}
      // Note: This is actually used.
      data-pdf-content=""
      data-page-count={numPages}
      style={{
        height: `${totalSize}px`,
        width: displayWidth > 0 ? `${displayWidth}px` : '100%',
        // Not flex centering: overflowing pages must stay reachable by scrolling.
        margin: '0 auto',
        position: 'relative',
      }}
    >
      {virtualItems.map((virtualItem) => {
        const index = virtualItem.index;
        const pageMeta = pages[index];
        const pageNumber = index + 1;

        // Calculate scale based on the rendered page width.
        const scale = displayWidth / pageMeta.width;

        const scaledWidth = displayWidth;
        const scaledHeight = Math.round(pageMeta.height * scale);

        return (
          <div
            key={virtualItem.key}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: displayWidth,
              height: `${virtualItem.size}px`,
              transform: `translateY(${virtualItem.start}px)`,
            }}
          >
            <PdfViewerPage
              unscaledWidth={pageMeta.width}
              unscaledHeight={pageMeta.height}
              scaledWidth={scaledWidth}
              scaledHeight={scaledHeight}
              pageNumber={pageNumber}
              pdf={pdf}
              scale={scale}
              customPageRenderer={customPageRenderer}
            />

            <p
              className={cn('my-2 text-center text-[11px] text-muted-foreground/80', {
                // Allocate room for the floating viewer toolbar.
                'pb-20': index === numPages - 1,
              })}
            >
              <Trans>
                Page {pageNumber} of {numPages}
              </Trans>
            </p>
          </div>
        );
      })}
    </div>
  );
};

const getDisplayWidth = (constraintWidth: number, zoom: number, maxPageWidth?: number) => {
  if (constraintWidth === 0) {
    return 0;
  }

  const baseWidth = maxPageWidth !== undefined ? Math.min(constraintWidth, maxPageWidth) : constraintWidth;

  return Math.floor(baseWidth * zoom);
};

// Shared by the virtual list `itemSize` and `computePageMetrics` so the two cannot drift apart.
const getPageItemSize = (pageMeta: PageMeta, displayWidth: number) => {
  const aspectRatio = pageMeta.height / pageMeta.width;

  return displayWidth * aspectRatio + PAGE_ITEM_EXTRA_HEIGHT;
};

const computePageMetrics = (pages: PageMeta[], displayWidth: number) => {
  const offsets: number[] = [];
  const sizes: number[] = [];

  let totalSize = 0;

  for (const pageMeta of pages) {
    const size = getPageItemSize(pageMeta, displayWidth);

    offsets.push(totalSize);
    sizes.push(size);
    totalSize += size;
  }

  return { offsets, sizes, totalSize };
};

type PdfViewerPageProps = {
  pageNumber: number;
  pdf: pdfjsLib.PDFDocumentProxy;
  unscaledWidth: number;
  unscaledHeight: number;
  scaledWidth: number;
  scaledHeight: number;
  scale: number;
  customPageRenderer?: React.FunctionComponent<{ pageData: PageRenderData }>;
};

const PdfViewerPage = ({
  pageNumber,
  pdf,
  unscaledWidth,
  unscaledHeight,
  scaledWidth,
  scaledHeight,
  scale,
  customPageRenderer: CustomPageRenderer,
}: PdfViewerPageProps) => {
  const { imageProps, imageLoadingState } = usePdfPageImage({
    pageNumber,
    pdf,
    unscaledWidth,
    unscaledHeight,
    scaledWidth,
    scaledHeight,
    scale,
  });

  // The page image is held back until the custom renderer has loaded its own
  // dependencies so both appear at once.
  const [isCustomRendererReady, setIsCustomRendererReady] = useState(false);

  const isPageReady = imageLoadingState === 'loaded' && (!CustomPageRenderer || isCustomRendererReady);

  return (
    // Must use ring instead of border since borders take up space inside the box,
    // which shrinks the page image (constrained to the box by `max-width: 100%`)
    <div
      data-pdf-page=""
      className="relative w-full rounded ring-1 ring-border"
      style={{ width: scaledWidth, height: scaledHeight }}
    >
      {CustomPageRenderer && imageLoadingState === 'loaded' && (
        <CustomPageRenderer
          pageData={{
            scale,
            pageIndex: pageNumber - 1,
            pageNumber,
            pageWidth: unscaledWidth,
            pageHeight: unscaledHeight,
            imageLoadingState,
            onReadyChange: setIsCustomRendererReady,
          }}
        />
      )}

      <PdfViewerPageImage imageLoadingState={imageLoadingState} isPageReady={isPageReady} imageProps={imageProps} />
    </div>
  );
};

/**
 * Manages rendering a page from a pdf.
 */
const usePdfPageImage = ({ pageNumber, pdf, scale, scaledWidth, scaledHeight }: PdfViewerPageProps) => {
  const analytics = useAnalytics();

  const [imageLoadingState, setImageLoadingState] = useState<ImageLoadingState>('loading');

  const [imageUrl, setImageUrl] = useState('');
  const objectUrlsRef = useRef<string[]>([]);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const renderedResolutionRef = useRef<number | null>(null);
  const renderedPageNumberRef = useRef<number | null>(null);
  const renderedPdfRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);

  useEffect(() => {
    return () => {
      for (const url of objectUrlsRef.current) {
        URL.revokeObjectURL(url);
      }

      objectUrlsRef.current = [];
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;

    const cancelRenderTask = () => {
      if (!renderTaskRef.current) {
        return;
      }

      renderTaskRef.current.cancel();
      renderTaskRef.current = null;
    };

    const hasMatchingRenderedImage = (resolution: number) => {
      return (
        renderedPdfRef.current === pdf &&
        renderedPageNumberRef.current === pageNumber &&
        renderedResolutionRef.current === resolution
      );
    };

    const setRenderedImageMeta = (resolution: number) => {
      renderedPdfRef.current = pdf;
      renderedPageNumberRef.current = pageNumber;
      renderedResolutionRef.current = resolution;
    };

    const renderAtResolution = async (resolution: number) => {
      let currentTask: pdfjsLib.RenderTask | null = null;

      try {
        if (isCancelled) {
          return;
        }

        if (hasMatchingRenderedImage(resolution)) {
          return;
        }

        cancelRenderTask();

        const page = await pdf.getPage(pageNumber);

        if (isCancelled) {
          return;
        }

        const renderScale = scale * resolution;
        const viewport = page.getViewport({ scale: renderScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);

        const context = canvas.getContext('2d');

        if (!context) {
          throw new Error('Failed to get canvas context');
        }

        currentTask = page.render({
          canvasContext: context,
          viewport,
          canvas,
        });
        renderTaskRef.current = currentTask;

        await currentTask.promise;

        if (isCancelled || renderTaskRef.current !== currentTask) {
          return;
        }

        const nextImageUrl = await canvasToObjectUrl(canvas);

        if (isCancelled || renderTaskRef.current !== currentTask) {
          URL.revokeObjectURL(nextImageUrl);
          return;
        }

        objectUrlsRef.current.push(nextImageUrl);
        setRenderedImageMeta(resolution);

        setImageUrl(nextImageUrl);
      } catch (err) {
        if (err instanceof Error && err.name === 'RenderingCancelledException') {
          return;
        }

        if (!isCancelled) {
          console.error(err);

          analytics.captureException(err, {
            source: 'pdf_viewer',
            location: 'pdf_page_render',
          });

          setImageLoadingState('error');
        }
      } finally {
        if (renderTaskRef.current === currentTask) {
          renderTaskRef.current = null;
        }
      }
    };

    void renderAtResolution(LOW_RENDER_RESOLUTION);

    idleTimerRef.current = setTimeout(() => {
      void renderAtResolution(HIGH_RENDER_RESOLUTION);
    }, IDLE_RENDER_DELAY);

    return () => {
      isCancelled = true;

      if (idleTimerRef.current) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }

      cancelRenderTask();
    };
  }, [pdf, pageNumber, scale]);

  const imageProps = useMemo(
    (): React.ImgHTMLAttributes<HTMLImageElement> & Record<string, unknown> & { alt: '' } => ({
      className: PDF_VIEWER_PAGE_CLASSNAME,
      width: scaledWidth,
      height: scaledHeight,
      // Pin the rendered size to the page size. Tailwind's preflight applies
      // `max-width: 100%; height: auto` to images, which would otherwise let
      // the container clamp the image out of alignment with the page overlay.
      style: {
        width: scaledWidth,
        height: scaledHeight,
        maxWidth: 'none',
      },
      alt: '',
      onLoad: () => {
        setImageLoadingState('loaded');

        for (const url of objectUrlsRef.current) {
          if (url !== imageUrl) {
            URL.revokeObjectURL(url);
          }
        }

        objectUrlsRef.current = imageUrl ? [imageUrl] : [];
      },
      onError: () => setImageLoadingState('error'),
      src: imageUrl,
      'data-page-number': pageNumber,
      draggable: false,
    }),
    [scaledWidth, scaledHeight, imageUrl, pageNumber],
  );

  return {
    imageProps,
    imageLoadingState,
  };
};
