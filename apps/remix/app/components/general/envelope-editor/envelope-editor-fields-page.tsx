import { useDebouncedValue } from '@documenso/lib/client-only/hooks/use-debounced-value';
import type { TLocalField } from '@documenso/lib/client-only/hooks/use-editor-fields';
import type { EnvelopeEditorTab } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { canFieldTypeBeGrouped } from '@documenso/lib/constants/field-groups';
import { PDF_VIEWER_ERROR_MESSAGES } from '@documenso/lib/constants/pdf-viewer-i18n';
import type { NormalizedFieldWithContext } from '@documenso/lib/server-only/ai/envelope/detect-fields/types';
import { EnvelopeContentType } from '@documenso/lib/types/envelope-content-meta';
import {
  FIELD_META_DEFAULT_VALUES,
  type TCheckboxFieldMeta,
  type TDateFieldMeta,
  type TDropdownFieldMeta,
  type TEmailFieldMeta,
  type TFieldMetaSchema,
  type TInitialsFieldMeta,
  type TNameFieldMeta,
  type TNumberFieldMeta,
  type TRadioFieldMeta,
  type TSignatureFieldMeta,
  type TTextFieldMeta,
} from '@documenso/lib/types/field-meta';
import { getEnvelopeItemPermissions } from '@documenso/lib/utils/envelope';
import { validateFieldGroup } from '@documenso/lib/utils/field-groups';
import { getOverlappingFieldPairs } from '@documenso/lib/utils/fields-overlap';
import { canRecipientFieldsBeModified } from '@documenso/lib/utils/recipients';
import { AnimateGenericFadeInOut } from '@documenso/ui/components/animate/animate-generic-fade-in-out';
import type { FieldGroupAutoCompleteOption } from '@documenso/ui/components/field/field-group-autocomplete-input';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import { Separator } from '@documenso/ui/primitives/separator';
import { Tabs, TabsContent } from '@documenso/ui/primitives/tabs';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { DocumentStatus, FieldType, RecipientRole } from '@prisma/client';
import { TabsList, TabsTrigger } from '@radix-ui/react-tabs';
import {
  AlertTriangleIcon,
  FileTextIcon,
  LayoutGridIcon,
  MousePointerIcon,
  PencilIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useRevalidator, useSearchParams } from 'react-router';
import { isDeepEqual } from 'remeda';
import { match } from 'ts-pattern';
import { AiFeaturesEnableDialog } from '~/components/dialogs/ai-features-enable-dialog';
import { AiFieldDetectionDialog } from '~/components/dialogs/ai-field-detection-dialog';
import { EnvelopeItemEditDialog } from '~/components/dialogs/envelope-item-edit-dialog';
import { EditorContentHighlightForm } from '~/components/forms/editor/editor-content-highlight-form';
import { EditorContentImageSettings } from '~/components/forms/editor/editor-content-image-settings';
import { EditorContentLineForm } from '~/components/forms/editor/editor-content-line-form';
import { EditorContentShapeForm } from '~/components/forms/editor/editor-content-shape-form';
import { EditorContentTextForm } from '~/components/forms/editor/editor-content-text-form';
import {
  EditorFieldAdvancedForm,
  type EditorFieldAdvancedFormValue,
} from '~/components/forms/editor/editor-field-advanced-form';
import { EditorFieldCheckboxForm } from '~/components/forms/editor/editor-field-checkbox-form';
import { EditorFieldDateForm } from '~/components/forms/editor/editor-field-date-form';
import { EditorFieldDropdownForm } from '~/components/forms/editor/editor-field-dropdown-form';
import { EditorFieldEmailForm } from '~/components/forms/editor/editor-field-email-form';
import { EditorFieldInitialsForm } from '~/components/forms/editor/editor-field-initials-form';
import { EditorFieldNameForm } from '~/components/forms/editor/editor-field-name-form';
import { EditorFieldNumberForm } from '~/components/forms/editor/editor-field-number-form';
import { EditorFieldRadioForm } from '~/components/forms/editor/editor-field-radio-form';
import { EditorFieldSignatureForm } from '~/components/forms/editor/editor-field-signature-form';
import { EditorFieldTextForm } from '~/components/forms/editor/editor-field-text-form';
import { EnvelopePdfViewer } from '~/components/general/pdf-viewer/envelope-pdf-viewer';
import { useCurrentTeam } from '~/providers/team';
import { ContentImageUploadDialog } from './content-image-upload-dialog';
import { ContentSettingsFormProvider } from './content-settings-form-provider';
import { EnvelopeEditorContentDragDrop } from './envelope-editor-content-drag-drop';
import { EnvelopeEditorFieldDragDrop } from './envelope-editor-fields-drag-drop';
import { EnvelopeEditorFieldsPageRenderer } from './envelope-editor-fields-page-renderer';
import { EnvelopeEditorInvalidDirectTemplateAlert } from './envelope-editor-invalid-direct-template-alert';
import { EnvelopeEditorViewOptions } from './envelope-editor-view-options';
import { EnvelopeRendererFileSelector } from './envelope-file-selector';
import { EnvelopeRecipientSelector } from './envelope-recipient-selector';

const FieldSettingsTypeTranslations: Record<FieldType, MessageDescriptor> = {
  [FieldType.SIGNATURE]: msg`Signature Settings`,
  [FieldType.FREE_SIGNATURE]: msg`Free Signature Settings`,
  [FieldType.TEXT]: msg`Text Settings`,
  [FieldType.DATE]: msg`Date Settings`,
  [FieldType.EMAIL]: msg`Email Settings`,
  [FieldType.NAME]: msg`Name Settings`,
  [FieldType.INITIALS]: msg`Initials Settings`,
  [FieldType.NUMBER]: msg`Number Settings`,
  [FieldType.RADIO]: msg`Radio Settings`,
  [FieldType.CHECKBOX]: msg`Checkbox Settings`,
  [FieldType.DROPDOWN]: msg`Dropdown Settings`,
};

const ContentSettingsTypeTranslations: Record<EnvelopeContentType, MessageDescriptor> = {
  [EnvelopeContentType.TEXT]: msg`Text Settings`,
  [EnvelopeContentType.LINE]: msg`Line Settings`,
  [EnvelopeContentType.SHAPE]: msg`Shape Settings`,
  [EnvelopeContentType.HIGHLIGHT]: msg`Highlight Settings`,
  [EnvelopeContentType.IMAGE]: msg`Image Settings`,
};

export const EnvelopeEditorFieldsPage = () => {
  const [searchParams] = useSearchParams();

  const team = useCurrentTeam();

  const scrollableContainerRef = useRef<HTMLDivElement>(null);

  const {
    envelope,
    editorFields,
    editorContents,
    navigateToStep,
    editorConfig,
    selectedEditorTab,
    setSelectedEditorTab,
  } = useCurrentEnvelopeEditor();

  const { currentEnvelopeItem, renderError, viewerControls } = useCurrentEnvelopeRender();

  const { _ } = useLingui();

  // Fields are hidden on the contents tab so the page reads as the document itself.
  const onEditorTabChange = (tab: EnvelopeEditorTab) => {
    setSelectedEditorTab(tab);
    viewerControls.setFieldsVisibility(tab === 'contents' ? 'hidden' : 'visible');
    viewerControls.setContentsVisibility('visible');
  };

  const [isAiFieldDialogOpen, setIsAiFieldDialogOpen] = useState(false);
  const [isAiEnableDialogOpen, setIsAiEnableDialogOpen] = useState(false);
  const { revalidate } = useRevalidator();

  const [isMobileFieldsPanelOpen, setIsMobileFieldsPanelOpen] = useState(false);
  const fieldsPanelId = useId();
  const fieldsPanelTriggerRef = useRef<HTMLButtonElement>(null);
  const closeFieldsPanelButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isMobileFieldsPanelOpen) {
      closeFieldsPanelButtonRef.current?.focus({ preventScroll: true });
    }
  }, [isMobileFieldsPanelOpen]);

  const dismissFieldsPanel = () => {
    setIsMobileFieldsPanelOpen(false);
    fieldsPanelTriggerRef.current?.focus({ preventScroll: true });
  };

  const envelopeItemPermissions = useMemo(
    () => getEnvelopeItemPermissions(envelope, envelope.recipients),
    [envelope, envelope.recipients],
  );

  const selectedField = useMemo(() => structuredClone(editorFields.selectedField), [editorFields.selectedField]);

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

  const updateSelectedFieldMeta = (fieldMeta: TFieldMetaSchema) => {
    if (!selectedField) {
      return;
    }

    const isMetaSame = isDeepEqual(selectedField.fieldMeta, fieldMeta);

    if (isMetaSame) {
      return;
    }

    // Group reconciliation (syncing shared meta to siblings) is handled by the editor fields hook.
    editorFields.updateFieldByFormId(selectedField.formId, { fieldMeta });
  };

  const updateSelectedFieldAdvanced = ({ groupId, externalId }: EditorFieldAdvancedFormValue) => {
    if (!selectedField) {
      return;
    }

    const isGroupIdSame = (selectedField.groupId ?? null) === groupId;
    const isExternalIdSame = (selectedField.externalId ?? null) === externalId;

    if (isGroupIdSame && isExternalIdSame) {
      return;
    }

    // Group reconciliation (adopting the new group's meta, keeping the old group valid)
    // is handled by the editor fields hook.
    editorFields.updateFieldByFormId(selectedField.formId, { groupId, externalId });
  };

  /**
   * Everything the group UI needs for the selected field, derived from the local fields.
   */
  const selectedFieldGroups = useMemo(() => {
    if (!selectedField) {
      return { allGroupIds: [], conflictingGroupIds: [], options: [], errors: [] };
    }

    const allGroupIds = new Set<string>();
    const joinableItemCountByGroupId = new Map<string, number>();
    const conflictingGroupIds = new Set<string>();

    const items: TLocalField[] = [];

    for (const field of editorFields.localFields) {
      if (!field.groupId) {
        continue;
      }

      allGroupIds.add(field.groupId);

      const isSameRecipientAndType =
        field.recipientId === selectedField.recipientId && field.type === selectedField.type;

      if (!isSameRecipientAndType) {
        conflictingGroupIds.add(field.groupId);
        continue;
      }

      if (field.groupId === selectedField.groupId) {
        items.push(field);
        continue;
      }

      joinableItemCountByGroupId.set(field.groupId, (joinableItemCountByGroupId.get(field.groupId) ?? 0) + 1);
    }

    const errors = selectedField.groupId ? validateFieldGroup(selectedField.groupId, items) : [];

    return {
      allGroupIds: Array.from(allGroupIds),
      conflictingGroupIds: Array.from(conflictingGroupIds),
      options: Array.from(joinableItemCountByGroupId.entries()).map(
        ([groupId, itemCount]): FieldGroupAutoCompleteOption => ({ groupId, itemCount }),
      ),
      errors,
    };
  }, [
    selectedField?.formId,
    selectedField?.groupId,
    selectedField?.recipientId,
    selectedField?.type,
    editorFields.localFields,
  ]);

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

  /**
   * Set the selected recipient to the first recipient in the envelope.
   */
  useEffect(() => {
    const firstSelectableRecipient = envelope.recipients.find(
      (recipient) => recipient.role === RecipientRole.SIGNER || recipient.role === RecipientRole.APPROVER,
    );

    editorFields.setSelectedRecipient(firstSelectableRecipient?.id ?? null);
  }, []);

  useEffect(() => {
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
  const hasViewOptions = currentEnvelopeItem !== null && !renderError;

  if (!editorConfig.general.allowAddFieldsStep) {
    return null;
  }

  return (
    <>
      {/* Never keyed: remounting it would remount the PDF viewer beneath it. */}
      <ContentSettingsFormProvider content={selectedContent ?? null}>
        <div className="relative flex h-full flex-col md:flex-row">
          {(hasFieldsPanel || hasViewOptions) && (
            <div className="flex shrink-0 items-center gap-2 border-border border-b bg-background px-3 py-1.5 md:hidden">
              {hasFieldsPanel && (
                <Button
                  ref={fieldsPanelTriggerRef}
                  type="button"
                  aria-controls={fieldsPanelId}
                  aria-expanded={isMobileFieldsPanelOpen}
                  className="gap-1.5 px-3"
                  onClick={() => setIsMobileFieldsPanelOpen(true)}
                >
                  <PlusIcon className="h-4 w-4" />
                  {selectedEditorTab === 'contents' ? <Trans>Add content</Trans> : <Trans>Add field</Trans>}
                </Button>
              )}

              {hasViewOptions && <EnvelopeEditorViewOptions allowContents={allowContents} />}
            </div>
          )}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto px-2" ref={scrollableContainerRef}>
            {/* Horizontal envelope item selector */}
            <EnvelopeRendererFileSelector
              className="px-0"
              fields={editorFields.localFields}
              renderItemAction={
                editorConfig.envelopeItems !== null &&
                editorConfig.envelopeItems.allowReplace &&
                envelopeItemPermissions.canFileBeChanged
                  ? (item) => (
                      <div className="relative flex h-5 w-5 flex-shrink-0 items-center justify-center">
                        <div
                          className={cn('h-2 w-2 rounded-full transition-opacity duration-150 group-hover:opacity-0', {
                            'bg-green-500': currentEnvelopeItem?.id === item.id,
                          })}
                        />
                        <EnvelopeItemEditDialog
                          envelopeItem={item}
                          allowConfigureTitle={editorConfig.envelopeItems?.allowConfigureTitle ?? false}
                          trigger={
                            <span
                              className="absolute inset-0 flex cursor-pointer items-center justify-center opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                              onClick={(e) => e.stopPropagation()}
                              data-testid={`envelope-item-edit-button-${item.id}`}
                            >
                              <PencilIcon className="h-3.5 w-3.5" />
                            </span>
                          }
                        />
                      </div>
                    )
                  : undefined
              }
            />

            <EnvelopeEditorInvalidDirectTemplateAlert />

            {/* Document View */}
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

                  <Button variant="outline" onClick={() => void navigateToStep('upload')}>
                    <Trans>Add Recipients</Trans>
                  </Button>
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
                  scrollParentRef={scrollableContainerRef}
                  errorMessage={PDF_VIEWER_ERROR_MESSAGES.editor}
                  toolbar={allowContents ? ['zoom', 'fields', 'contents'] : ['zoom', 'fields']}
                  toolbarClassName="hidden md:flex"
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

          {/* Right Section - Form Fields Panel */}
          {hasFieldsPanel && (
            <>
              {isMobileFieldsPanelOpen && (
                <div
                  role="presentation"
                  className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm md:hidden"
                  onClick={dismissFieldsPanel}
                />
              )}

              {/*
               * Always mounted and toggled with CSS rather than a Sheet/Drawer: the field
               * palette registers window-level mouse listeners that must survive the panel
               * closing mid click-to-place, and unmounting would also double-mount the field
               * settings forms and AI dialogs. `invisible` keeps the closed overlay out of
               * the tab order and accessibility tree.
               */}
              <div
                id={fieldsPanelId}
                className={cn(
                  'fixed inset-y-0 right-0 z-50 w-80 max-w-[85vw] overflow-y-auto border-border border-l bg-background py-4 duration-200',
                  isMobileFieldsPanelOpen
                    ? 'translate-x-0 shadow-xl transition-transform'
                    : 'invisible translate-x-full transition-[translate,visibility]',
                  'md:visible md:sticky md:top-0 md:z-auto md:h-full md:w-80 md:max-w-none md:flex-shrink-0 md:translate-x-0 md:transform-none md:py-2 md:shadow-none md:transition-none',
                )}
              >
                <div className="mb-4 flex items-center justify-between px-4 md:hidden">
                  <h3 className="font-semibold text-foreground text-sm">
                    {selectedEditorTab === 'contents' ? <Trans>Contents</Trans> : <Trans>Fields</Trans>}
                  </h3>

                  <Button ref={closeFieldsPanelButtonRef} variant="ghost" size="sm" onClick={dismissFieldsPanel}>
                    <XIcon className="h-4 w-4" />
                    <span className="sr-only">
                      <Trans>Close</Trans>
                    </span>
                  </Button>
                </div>

                <Tabs
                  value={selectedEditorTab}
                  onValueChange={(value) => onEditorTabChange(value as EnvelopeEditorTab)}
                >
                  {allowContents && (
                    <TabsList className="-mt-4 flex w-full flex-row border-b pt-2 text-muted-foreground text-sm">
                      <TabsTrigger
                        className="group flex min-h-12 w-1/2 items-center justify-center px-2 text-center hover:text-muted-foreground/80 data-[state=active]:shadow-[inset_0_-2px_0_0_hsl(var(--primary))]"
                        value="fields"
                      >
                        <MousePointerIcon className="mr-2 -ml-1 h-3.5 w-3.5 group-data-[state=active]:text-primary" />
                        <Trans>Fields</Trans>
                      </TabsTrigger>

                      <TabsTrigger
                        className="group flex min-h-12 w-1/2 items-center justify-center px-2 text-center hover:text-muted-foreground/80 data-[state=active]:shadow-[inset_0_-2px_0_0_hsl(var(--primary))]"
                        value="contents"
                      >
                        <LayoutGridIcon className="mr-2 -ml-1 h-3.5 w-3.5 group-data-[state=active]:text-primary" />
                        <Trans>Contents</Trans>
                      </TabsTrigger>
                    </TabsList>
                  )}

                  {/* Fields tab */}
                  <TabsContent value="fields">
                    {/* Recipient selector section. */}
                    <section className="px-4">
                      <h3 className="mb-2 font-semibold text-foreground text-sm">
                        <Trans>Selected Recipient</Trans>
                      </h3>

                      <EnvelopeRecipientSelector
                        selectedRecipient={editorFields.selectedRecipient}
                        onSelectedRecipientChange={(recipient) => editorFields.setSelectedRecipient(recipient.id)}
                        recipients={envelope.recipients}
                        fields={envelope.fields}
                        className="w-full"
                        align="end"
                      />

                      {editorFields.selectedRecipient &&
                        !canRecipientFieldsBeModified(editorFields.selectedRecipient, envelope.fields) && (
                          <Alert className="mt-4" variant="warning">
                            <AlertDescription>
                              <Trans>
                                This recipient can no longer be modified as they have signed a field, or completed the
                                document.
                              </Trans>
                            </AlertDescription>
                          </Alert>
                        )}
                    </section>

                    <Separator className="my-4" />

                    {/* Add fields section. */}
                    <section className="px-4">
                      <h3 className="mb-2 font-semibold text-foreground text-sm">
                        <Trans>Add Fields</Trans>
                      </h3>

                      <EnvelopeEditorFieldDragDrop
                        onFieldSelect={() => setIsMobileFieldsPanelOpen(false)}
                        selectedRecipientId={editorFields.selectedRecipient?.id ?? null}
                        selectedEnvelopeItemId={currentEnvelopeItem?.id ?? null}
                      />

                      {editorConfig.fields?.allowAIDetection && (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mt-4 w-full"
                            onClick={onDetectClick}
                            disabled={envelope.status !== DocumentStatus.DRAFT}
                            title={
                              envelope.status !== DocumentStatus.DRAFT
                                ? _(msg`You can only detect fields in draft envelopes`)
                                : undefined
                            }
                          >
                            <SparklesIcon className="mr-2 -ml-1 h-4 w-4" />
                            <Trans>Detect with AI</Trans>
                          </Button>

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
                    </section>

                    {/* Field details section. */}
                    <AnimateGenericFadeInOut key={editorFields.selectedField?.formId}>
                      {selectedField && (
                        <section>
                          <Separator className="my-4" />

                          {searchParams.get('devmode') && (
                            <>
                              <div className="px-4">
                                <h3 className="mb-3 font-semibold text-foreground text-sm">
                                  <Trans>Developer Mode</Trans>
                                </h3>

                                <div className="space-y-2 rounded-md border border-border bg-muted/50 p-3 text-foreground text-sm">
                                  {selectedField.id && (
                                    <p>
                                      <span className="min-w-12 text-muted-foreground">
                                        <Trans>Field ID:</Trans>
                                      </span>{' '}
                                      {selectedField.id}
                                    </p>
                                  )}
                                  <p>
                                    <span className="min-w-12 text-muted-foreground">
                                      <Trans>Recipient ID:</Trans>
                                    </span>{' '}
                                    {selectedField.recipientId}
                                  </p>
                                  <p>
                                    <span className="min-w-12 text-muted-foreground">
                                      <Trans>Pos X:</Trans>
                                    </span>{' '}
                                    {selectedField.positionX.toFixed(2)}
                                  </p>
                                  <p>
                                    <span className="min-w-12 text-muted-foreground">
                                      <Trans>Pos Y:</Trans>
                                    </span>{' '}
                                    {selectedField.positionY.toFixed(2)}
                                  </p>
                                  <p>
                                    <span className="min-w-12 text-muted-foreground">
                                      <Trans>Width:</Trans>
                                    </span>{' '}
                                    {selectedField.width.toFixed(2)}
                                  </p>
                                  <p>
                                    <span className="min-w-12 text-muted-foreground">
                                      <Trans>Height:</Trans>
                                    </span>{' '}
                                    {selectedField.height.toFixed(2)}
                                  </p>
                                </div>
                              </div>

                              <Separator className="my-4" />
                            </>
                          )}

                          <div className="px-4 [&_label]:text-foreground/70 [&_label]:text-xs">
                            <h3 className="font-semibold text-sm">
                              {_(FieldSettingsTypeTranslations[selectedField.type])}
                            </h3>

                            <div key={editorFields.getFieldMetaRewriteCount(selectedField.formId)}>
                              {match(selectedField.type)
                                .with(FieldType.SIGNATURE, () => (
                                  <EditorFieldSignatureForm
                                    value={selectedField?.fieldMeta as TSignatureFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.CHECKBOX, () => (
                                  <EditorFieldCheckboxForm
                                    value={selectedField?.fieldMeta as TCheckboxFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.DATE, () => (
                                  <EditorFieldDateForm
                                    value={selectedField?.fieldMeta as TDateFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.DROPDOWN, () => (
                                  <EditorFieldDropdownForm
                                    value={selectedField?.fieldMeta as TDropdownFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.EMAIL, () => (
                                  <EditorFieldEmailForm
                                    value={selectedField?.fieldMeta as TEmailFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.INITIALS, () => (
                                  <EditorFieldInitialsForm
                                    value={selectedField?.fieldMeta as TInitialsFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.NAME, () => (
                                  <EditorFieldNameForm
                                    value={selectedField?.fieldMeta as TNameFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.NUMBER, () => (
                                  <EditorFieldNumberForm
                                    value={selectedField?.fieldMeta as TNumberFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.RADIO, () => (
                                  <EditorFieldRadioForm
                                    value={selectedField?.fieldMeta as TRadioFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .with(FieldType.TEXT, () => (
                                  <EditorFieldTextForm
                                    value={selectedField?.fieldMeta as TTextFieldMeta | undefined}
                                    onValueChange={(value) => updateSelectedFieldMeta(value)}
                                  />
                                ))
                                .otherwise(() => null)}
                            </div>

                            <Separator className="-mx-4 my-4 w-auto" />

                            <EditorFieldAdvancedForm
                              value={{
                                groupId: selectedField.groupId ?? null,
                                externalId: selectedField.externalId ?? null,
                              }}
                              onValueChange={updateSelectedFieldAdvanced}
                              isGroupable={canFieldTypeBeGrouped(selectedField.type)}
                              groupOptions={selectedFieldGroups.options}
                              conflictingGroupIds={selectedFieldGroups.conflictingGroupIds}
                              allGroupIds={selectedFieldGroups.allGroupIds}
                            />

                            {selectedFieldGroups.errors.length > 0 && (
                              <Alert variant="destructive" className="mt-3" data-testid="field-form-group-errors">
                                <AlertTitle>
                                  <Trans>Invalid field group</Trans>
                                </AlertTitle>
                                <AlertDescription>
                                  <ul className="list-disc pl-4">
                                    {selectedFieldGroups.errors.map((error) => (
                                      <li key={error}>{error}</li>
                                    ))}
                                  </ul>
                                </AlertDescription>
                              </Alert>
                            )}
                          </div>
                        </section>
                      )}
                    </AnimateGenericFadeInOut>
                  </TabsContent>

                  {/* Contents tab */}
                  {allowContents && (
                    <TabsContent value="contents">
                      <section className="px-4">
                        <h3 className="mb-2 font-semibold text-foreground text-sm">
                          <Trans>Add Content</Trans>
                        </h3>

                        <EnvelopeEditorContentDragDrop
                          selectedEnvelopeItemId={currentEnvelopeItem.id}
                          onContentSelect={() => setIsMobileFieldsPanelOpen(false)}
                        />
                      </section>

                      {/* Content details section. */}
                      <AnimateGenericFadeInOut key={editorContents.selectedContent?.formId}>
                        {selectedContent && (
                          <section>
                            <Separator className="my-4" />

                            <div className="px-4 [&_label]:text-foreground/70 [&_label]:text-xs">
                              <h3 className="font-semibold text-sm">
                                {_(ContentSettingsTypeTranslations[selectedContent.contentMeta.type])}
                              </h3>

                              {match(selectedContent.contentMeta.type)
                                .with(EnvelopeContentType.TEXT, () => <EditorContentTextForm />)
                                .with(EnvelopeContentType.LINE, () => <EditorContentLineForm />)
                                .with(EnvelopeContentType.SHAPE, () => <EditorContentShapeForm />)
                                .with(EnvelopeContentType.HIGHLIGHT, () => <EditorContentHighlightForm />)
                                .with(EnvelopeContentType.IMAGE, () => (
                                  <EditorContentImageSettings
                                    formId={selectedContent.formId}
                                    dataContentId={selectedContent.dataContentId ?? null}
                                  />
                                ))
                                .exhaustive()}
                            </div>
                          </section>
                        )}
                      </AnimateGenericFadeInOut>
                    </TabsContent>
                  )}
                </Tabs>
              </div>
            </>
          )}
        </div>
      </ContentSettingsFormProvider>

      <ContentImageUploadDialog.Root />
    </>
  );
};
