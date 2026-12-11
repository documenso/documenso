import { useDebouncedValue } from '@documenso/lib/client-only/hooks/use-debounced-value';
import { useIsDesktop } from '@documenso/lib/client-only/hooks/use-is-desktop';
import { useLatestRef } from '@documenso/lib/client-only/hooks/use-latest-ref';
import type { EnvelopeEditorTab } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { PDF_VIEWER_ERROR_MESSAGES } from '@documenso/lib/constants/pdf-viewer-i18n';
import type { NormalizedFieldWithContext } from '@documenso/lib/server-only/ai/envelope/detect-fields/types';
import { FIELD_META_DEFAULT_VALUES } from '@documenso/lib/types/field-meta';
import { getEnvelopeItemPermissions } from '@documenso/lib/utils/envelope';
import { getOverlappingFieldPairs } from '@documenso/lib/utils/fields-overlap';
import { Alert, AlertDescription, AlertTitle } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import { FRIENDLY_FIELD_TYPE } from '@documenso/ui/primitives/document-flow/types';
import { Trans, useLingui } from '@lingui/react/macro';
import { FieldType, RecipientRole } from '@prisma/client';
import { AlertTriangleIcon, FileTextIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRevalidator } from 'react-router';

import { AiFeaturesEnableDialog } from '~/components/dialogs/ai-features-enable-dialog';
import { AiFieldDetectionDialog } from '~/components/dialogs/ai-field-detection-dialog';
import { EnvelopeItemEditDialog } from '~/components/dialogs/envelope-item-edit-dialog';
import { EnvelopePdfViewer } from '~/components/general/pdf-viewer/envelope-pdf-viewer';
import { useCurrentTeam } from '~/providers/team';

import { ContentImageUploadDialog } from './content-image-upload-dialog';
import { ContentSettingsFormProvider } from './content-settings-form-provider';
import { buildContentMeta, resolveContentDragBounds } from './envelope-editor-content-drag-drop';
import { createPlacedField } from './envelope-editor-fields-drag-drop';
import { EnvelopeEditorFieldsPageRenderer } from './envelope-editor-fields-page-renderer';
import { EnvelopeEditorFieldsPanel } from './envelope-editor-fields-panel';
import { EnvelopeEditorInvalidDirectTemplateAlert } from './envelope-editor-invalid-direct-template-alert';
import { EnvelopeEditorItemPlacement } from './envelope-editor-item-placement';
import { EnvelopeEditorMobileDocumentRow } from './envelope-editor-mobile-document-row';
import { EnvelopeRendererFileSelector } from './envelope-file-selector';
import { usePendingPlacement } from './use-envelope-editor-placement';

export const EnvelopeEditorFieldsPage = () => {
  const team = useCurrentTeam();
  const isDesktop = useIsDesktop();
  const { t } = useLingui();

  const $scrollableContainer = useRef<HTMLDivElement>(null);
  const $addFieldButton = useRef<HTMLButtonElement>(null);
  const $cancelPlacementButton = useRef<HTMLButtonElement>(null);

  const {
    envelope,
    editorFields,
    editorContents,
    navigateToStep,
    editorConfig,
    selectedEditorTab,
    setSelectedEditorTab,
    getRecipientColorKey,
  } = useCurrentEnvelopeEditor();

  const { currentEnvelopeItem, viewerControls } = useCurrentEnvelopeRender();

  const [isAiFieldDialogOpen, setIsAiFieldDialogOpen] = useState(false);
  const [isAiEnableDialogOpen, setIsAiEnableDialogOpen] = useState(false);
  const { revalidate } = useRevalidator();

  const [isMobileFieldsPanelOpen, setIsMobileFieldsPanelOpen] = useState(false);
  const fieldsPanelId = useId();
  const { pendingPlacement, isPlacing, setPendingPlacement, cancelPlacement } = usePendingPlacement();
  const isPlacingRef = useLatestRef(isPlacing);

  // Fields are hidden on the contents tab so the page reads as the document itself.
  const onEditorTabChange = (tab: EnvelopeEditorTab) => {
    cancelPlacement();
    setSelectedEditorTab(tab);
    viewerControls.setFieldsVisibility(tab === 'contents' ? 'hidden' : 'visible');
    viewerControls.setContentsVisibility('visible');
  };

  const envelopeItemPermissions = useMemo(
    () => getEnvelopeItemPermissions(envelope, envelope.recipients),
    [envelope, envelope.recipients],
  );

  const selectedContent = useMemo(
    () => structuredClone(editorContents.selectedContent),
    [editorContents.selectedContent],
  );

  /**
   * Debounce the fields used for overlap detection so we don't recompute on every
   * small drag/resize movement, which is expensive on large field counts and can
   * bog down lower-end devices.
   */
  const debouncedLocalFields = useDebouncedValue(editorFields.localFields, 300);

  /**
   * Fields that significantly overlap each other. Overlapping fields render poorly in
   * the editor and can behave unexpectedly during signing, so we warn the author here.
   */
  const overlappingFieldPairs = useMemo(
    () =>
      getOverlappingFieldPairs(
        debouncedLocalFields.map((field) => ({
          id: field.formId,
          envelopeItemId: field.envelopeItemId,
          page: field.page,
          positionX: field.positionX,
          positionY: field.positionY,
          width: field.width,
          height: field.height,
        })),
      ),
    [debouncedLocalFields],
  );

  const onFieldDetectionComplete = (fields: NormalizedFieldWithContext[]) => {
    for (const field of fields) {
      editorFields.addField({
        height: field.height,
        width: field.width,
        positionX: field.positionX,
        positionY: field.positionY,
        type: field.type,
        envelopeItemId: field.envelopeItemId,
        recipientId: field.recipientId,
        page: field.pageNumber,
        fieldMeta: structuredClone(FIELD_META_DEFAULT_VALUES[field.type]),
      });
    }

    setIsAiFieldDialogOpen(false);
  };

  useEffect(() => {
    const firstSelectableRecipient = envelope.recipients.find(
      (recipient) => recipient.role === RecipientRole.SIGNER || recipient.role === RecipientRole.APPROVER,
    );

    editorFields.setSelectedRecipient(firstSelectableRecipient?.id ?? null);
  }, []);

  useEffect(() => {
    cancelPlacement();

    if (editorFields.selectedField && editorFields.selectedField.envelopeItemId !== currentEnvelopeItem?.id) {
      editorFields.setSelectedField(null);
    }

    if (editorContents.selectedContent && editorContents.selectedContent.envelopeItemId !== currentEnvelopeItem?.id) {
      editorContents.setSelectedContent(null);
    }
  }, [currentEnvelopeItem?.id]);

  const onDetectClick = () => {
    setIsMobileFieldsPanelOpen(false);

    if (!team.preferences.aiFeaturesEnabled) {
      setIsAiEnableDialogOpen(true);
      return;
    }

    setIsAiFieldDialogOpen(true);
  };

  const onAiFeaturesEnabled = () => {
    void revalidate().then(() => {
      setIsAiEnableDialogOpen(false);
      setIsAiFieldDialogOpen(true);
    });
  };

  const { allowContents } = editorConfig.actions;
  const hasFieldsPanel = currentEnvelopeItem !== null && envelope.recipients.length > 0;
  const canEditDocument = Boolean(editorConfig.envelopeItems?.allowReplace && envelopeItemPermissions.canFileBeChanged);

  if (!editorConfig.general.allowAddFieldsStep) {
    return null;
  }

  const documentSelector = (
    <EnvelopeRendererFileSelector
      className="px-0"
      compact={!isDesktop}
      fields={editorFields.localFields}
      renderItemAction={
        canEditDocument
          ? (item) => (
              <EnvelopeItemEditDialog
                envelopeItem={item}
                allowConfigureTitle={editorConfig.envelopeItems?.allowConfigureTitle ?? false}
                trigger={
                  <button
                    type="button"
                    aria-label={t`Edit ${item.title}`}
                    data-testid={`envelope-item-edit-button-${item.id}`}
                    className="relative grid w-9 shrink-0 cursor-pointer place-items-center rounded-[inherit] text-muted-foreground hover:text-foreground md:mr-1 md:w-11"
                  >
                    {currentEnvelopeItem?.id === item.id && (
                      <span
                        aria-hidden
                        className="hidden size-2 rounded-full bg-green-500 transition-opacity group-focus-within:opacity-0 group-hover:opacity-0 md:[@media(pointer:fine)]:block"
                      />
                    )}
                    <PencilIcon className="absolute size-4 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 md:size-3.5 md:[@media(pointer:fine)]:opacity-0" />
                  </button>
                }
              />
            )
          : undefined
      }
    />
  );

  return (
    <>
      {/* Never keyed: remounting it would remount the PDF viewer beneath it. */}
      <ContentSettingsFormProvider content={selectedContent ?? null}>
        <div className="relative flex h-full flex-col md:flex-row">
          {!isDesktop && currentEnvelopeItem && (
            <EnvelopeEditorMobileDocumentRow
              placementLabel={pendingPlacement ? t(pendingPlacement.item.name) : null}
              showPlacementRecipient={pendingPlacement?.kind === 'field'}
              onCancel={cancelPlacement}
              cancelRef={$cancelPlacementButton}
            >
              {documentSelector}
              {hasFieldsPanel && (
                <Button
                  ref={$addFieldButton}
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-10 gap-1.5 justify-self-start bg-background px-3 text-foreground"
                  aria-haspopup="dialog"
                  aria-controls={fieldsPanelId}
                  aria-expanded={isMobileFieldsPanelOpen}
                  onClick={() => {
                    if (selectedEditorTab !== 'fields') {
                      onEditorTabChange('fields');
                    }
                    setIsMobileFieldsPanelOpen(true);
                  }}
                >
                  <PlusIcon className="size-4" />
                  <Trans>Add field</Trans>
                </Button>
              )}
            </EnvelopeEditorMobileDocumentRow>
          )}

          <div
            data-testid="envelope-editor-pdf-scroller"
            className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-2"
            ref={$scrollableContainer}
          >
            {isDesktop && documentSelector}

            <EnvelopeEditorInvalidDirectTemplateAlert />

            <div className="mt-4 flex h-full flex-col items-center justify-center">
              {envelope.recipients.length === 0 && (
                <Alert
                  variant="neutral"
                  className="mb-4 flex max-w-[800px] flex-row items-center justify-between space-y-0 rounded-sm border border-border bg-background"
                >
                  <div className="flex flex-col gap-1">
                    <AlertTitle>
                      <Trans>Missing Recipients</Trans>
                    </AlertTitle>
                    <AlertDescription>
                      <Trans>You need at least one recipient to add fields</Trans>
                    </AlertDescription>
                  </div>

                  {editorConfig.general.allowUploadAndRecipientStep && (
                    <Button variant="outline" onClick={() => navigateToStep('upload')}>
                      <Trans>Add Recipients</Trans>
                    </Button>
                  )}
                </Alert>
              )}

              {overlappingFieldPairs.length > 0 && (
                <Alert
                  variant="warning"
                  className="mt-20 mb-4 flex w-full max-w-[800px] flex-row items-center justify-between space-y-0 rounded-sm"
                >
                  <div className="flex flex-row items-start gap-3">
                    <AlertTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0" />

                    <div className="flex flex-col gap-1">
                      <AlertTitle>
                        <Trans>Overlapping fields detected</Trans>
                      </AlertTitle>
                      <AlertDescription>
                        <Trans>
                          Some fields are placed on top of each other. This may complicate the signing process or cause
                          fields to not work as expected.
                        </Trans>
                      </AlertDescription>
                    </div>
                  </div>
                </Alert>
              )}

              {currentEnvelopeItem !== null ? (
                <EnvelopePdfViewer
                  customPageRenderer={EnvelopeEditorFieldsPageRenderer}
                  scrollParentRef={$scrollableContainer}
                  errorMessage={PDF_VIEWER_ERROR_MESSAGES.editor}
                  toolbar={allowContents ? ['zoom', 'fields', 'contents'] : ['zoom', 'fields']}
                />
              ) : (
                <div className="flex flex-col items-center justify-center py-32">
                  <FileTextIcon className="h-10 w-10 text-muted-foreground" />
                  <p className="mt-1 text-foreground text-sm">
                    <Trans>No documents found</Trans>
                  </p>
                  <p className="mt-1 text-muted-foreground text-sm">
                    <Trans>Please upload a document to continue</Trans>
                  </p>
                </div>
              )}
            </div>
          </div>

          {hasFieldsPanel && (
            <>
              <EnvelopeEditorFieldsPanel
                isDesktop={isDesktop}
                id={fieldsPanelId}
                open={isMobileFieldsPanelOpen}
                onOpenChange={setIsMobileFieldsPanelOpen}
                onReturnFocus={() => {
                  const $target = isPlacingRef.current ? $cancelPlacementButton.current : $addFieldButton.current;
                  $target?.focus({ preventScroll: true });
                }}
                selectedContent={selectedContent ?? null}
                pendingPlacement={pendingPlacement}
                onEditorTabChange={onEditorTabChange}
                onFieldSelect={(field) => {
                  viewerControls.setFieldsVisibility('visible');
                  setPendingPlacement({ kind: 'field', item: field });
                }}
                onContentSelect={(content) => {
                  viewerControls.setContentsVisibility('visible');
                  setPendingPlacement({ kind: 'content', item: content });
                }}
                onDetectClick={onDetectClick}
              />

              {pendingPlacement?.kind === 'field' && editorFields.selectedRecipient && (
                <EnvelopeEditorItemPlacement
                  label={t(FRIENDLY_FIELD_TYPE[pendingPlacement.item.type])}
                  colorKey={getRecipientColorKey(editorFields.selectedRecipient.id)}
                  labelClassName={pendingPlacement.item.type === FieldType.SIGNATURE ? 'font-signature' : undefined}
                  onCancel={cancelPlacement}
                  onPlace={(location) => {
                    const selectedRecipient = editorFields.selectedRecipient;

                    if (selectedRecipient) {
                      editorFields.addField(
                        createPlacedField({
                          envelopeItemId: currentEnvelopeItem.id,
                          recipientId: selectedRecipient.id,
                          type: pendingPlacement.item.type,
                          ...location,
                        }),
                      );
                    }

                    cancelPlacement();
                  }}
                />
              )}
              {pendingPlacement?.kind === 'content' && (
                <EnvelopeEditorItemPlacement
                  label={t(pendingPlacement.item.name)}
                  colorKey="green"
                  getBounds={($page) => resolveContentDragBounds(pendingPlacement.item, $page)}
                  onCancel={cancelPlacement}
                  onPlace={(location) => {
                    editorContents.addContent({
                      envelopeItemId: currentEnvelopeItem.id,
                      contentMeta: buildContentMeta({
                        item: pendingPlacement.item,
                        ...location,
                      }),
                    });

                    cancelPlacement();
                  }}
                />
              )}
              {editorConfig.fields?.allowAIDetection && (
                <>
                  <AiFieldDetectionDialog
                    open={isAiFieldDialogOpen}
                    onOpenChange={setIsAiFieldDialogOpen}
                    onComplete={onFieldDetectionComplete}
                    envelopeId={envelope.id}
                    teamId={envelope.teamId}
                  />

                  <AiFeaturesEnableDialog
                    open={isAiEnableDialogOpen}
                    onOpenChange={setIsAiEnableDialogOpen}
                    onEnabled={onAiFeaturesEnabled}
                  />
                </>
              )}
            </>
          )}
        </div>
      </ContentSettingsFormProvider>

      <ContentImageUploadDialog.Root />
    </>
  );
};
