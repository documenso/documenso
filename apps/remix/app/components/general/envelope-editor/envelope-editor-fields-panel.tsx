import type { TLocalContent } from '@documenso/lib/client-only/hooks/use-editor-contents';
import type { TLocalField } from '@documenso/lib/client-only/hooks/use-editor-fields';
import type { EnvelopeEditorTab } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { canFieldTypeBeGrouped } from '@documenso/lib/constants/field-groups';
import { EnvelopeContentType } from '@documenso/lib/types/envelope-content-meta';
import type {
  TCheckboxFieldMeta,
  TDateFieldMeta,
  TDropdownFieldMeta,
  TEmailFieldMeta,
  TFieldMetaSchema,
  TInitialsFieldMeta,
  TNameFieldMeta,
  TNumberFieldMeta,
  TRadioFieldMeta,
  TSignatureFieldMeta,
  TTextFieldMeta,
} from '@documenso/lib/types/field-meta';
import { validateFieldGroup } from '@documenso/lib/utils/field-groups';
import { canRecipientFieldsBeModified } from '@documenso/lib/utils/recipients';
import { AnimateGenericFadeInOut } from '@documenso/ui/components/animate/animate-generic-fade-in-out';
import type { FieldGroupAutoCompleteOption } from '@documenso/ui/components/field/field-group-autocomplete-input';
import { Alert, AlertDescription, AlertTitle } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import { Separator } from '@documenso/ui/primitives/separator';
import { Tabs, TabsContent } from '@documenso/ui/primitives/tabs';
import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { Trans, useLingui } from '@lingui/react/macro';
import { DocumentStatus, FieldType } from '@prisma/client';
import * as Dialog from '@radix-ui/react-dialog';
import { TabsList, TabsTrigger } from '@radix-ui/react-tabs';
import { LayoutGridIcon, MousePointerIcon, SparklesIcon, XIcon } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { isDeepEqual } from 'remeda';
import { match } from 'ts-pattern';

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

import { type ContentDragDropItem, EnvelopeEditorContentDragDrop } from './envelope-editor-content-drag-drop';
import { EnvelopeEditorFieldDragDrop, type FieldDragDropItem } from './envelope-editor-fields-drag-drop';
import { EnvelopeRecipientSelector } from './envelope-recipient-selector';
import type { PendingPlacement } from './use-envelope-editor-placement';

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

type EnvelopeEditorFieldsPanelProps = {
  isDesktop: boolean;
  id: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReturnFocus: () => void;
  selectedContent: TLocalContent | null;
  pendingPlacement: PendingPlacement | null;
  onEditorTabChange: (tab: EnvelopeEditorTab) => void;
  onFieldSelect: (field: FieldDragDropItem) => void;
  onContentSelect: (content: ContentDragDropItem) => void;
  onDetectClick: () => void;
};

export const EnvelopeEditorFieldsPanel = ({
  isDesktop,
  id,
  open,
  onOpenChange,
  onReturnFocus,
  selectedContent,
  pendingPlacement,
  onEditorTabChange,
  onFieldSelect,
  onContentSelect,
  onDetectClick,
}: EnvelopeEditorFieldsPanelProps) => {
  const [searchParams] = useSearchParams();
  const { t } = useLingui();

  const { envelope, editorFields, editorContents, editorConfig, selectedEditorTab } = useCurrentEnvelopeEditor();

  const selectedField = useMemo(() => structuredClone(editorFields.selectedField), [editorFields.selectedField]);

  const updateSelectedFieldMeta = (fieldMeta: TFieldMetaSchema) => {
    if (!selectedField) {
      return;
    }

    if (isDeepEqual(selectedField.fieldMeta, fieldMeta)) {
      return;
    }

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

    editorFields.updateFieldByFormId(selectedField.formId, { groupId, externalId });
  };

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

  useEffect(() => {
    if (isDesktop && open) {
      onOpenChange(false);
    }
  }, [isDesktop, open, onOpenChange]);

  const { allowContents } = editorConfig.actions;

  const content = (
    <Tabs value={selectedEditorTab} onValueChange={(value) => onEditorTabChange(value as EnvelopeEditorTab)}>
      {allowContents && (
        <TabsList className="flex w-full flex-row border-b text-muted-foreground text-sm md:-mt-4 md:pt-2">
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

      <TabsContent value="fields">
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
                    This recipient can no longer be modified as they have signed a field, or completed the document.
                  </Trans>
                </AlertDescription>
              </Alert>
            )}
        </section>

        <Separator className="my-4" />

        <section className="px-4">
          <h3 className="mb-2 font-semibold text-foreground text-sm">
            <Trans>Add Fields</Trans>
          </h3>

          <EnvelopeEditorFieldDragDrop
            selectedField={pendingPlacement?.kind === 'field' ? pendingPlacement.item.type : null}
            selectedRecipientId={editorFields.selectedRecipient?.id ?? null}
            onFieldSelect={onFieldSelect}
            onPick={() => onOpenChange(false)}
          />

          {editorConfig.fields?.allowAIDetection && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4 w-full"
              onClick={onDetectClick}
              disabled={envelope.status !== DocumentStatus.DRAFT}
              title={
                envelope.status !== DocumentStatus.DRAFT ? t`You can only detect fields in draft envelopes` : undefined
              }
            >
              <SparklesIcon className="mr-2 -ml-1 h-4 w-4" />
              <Trans>Detect with AI</Trans>
            </Button>
          )}
        </section>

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
                <h3 className="font-semibold text-sm">{t(FieldSettingsTypeTranslations[selectedField.type])}</h3>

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

      {allowContents && (
        <TabsContent value="contents">
          <section className="px-4">
            <h3 className="mb-2 font-semibold text-foreground text-sm">
              <Trans>Add Content</Trans>
            </h3>

            <EnvelopeEditorContentDragDrop
              selectedContent={pendingPlacement?.kind === 'content' ? pendingPlacement.item : null}
              onContentSelect={onContentSelect}
              onPick={() => onOpenChange(false)}
            />
          </section>

          <AnimateGenericFadeInOut key={editorContents.selectedContent?.formId}>
            {selectedContent && (
              <section>
                <Separator className="my-4" />

                <div className="px-4 [&_label]:text-foreground/70 [&_label]:text-xs">
                  <h3 className="font-semibold text-sm">
                    {t(ContentSettingsTypeTranslations[selectedContent.contentMeta.type])}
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
  );

  if (isDesktop) {
    return (
      <aside className="sticky top-0 h-full w-80 shrink-0 overflow-y-auto border-border border-l bg-background py-2">
        {content}
      </aside>
    );
  }

  // Uses Radix Dialog at z-50 instead of Sheet (z-[61]) so popovers opened inside this sheet
  // (e.g. EnvelopeRecipientSelector at z-50) stack above it rather than behind it.
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/25" />
        <Dialog.Content
          id={id}
          aria-describedby={undefined}
          className="slide-in-from-bottom-4 fixed inset-x-0 bottom-0 z-50 max-h-[78dvh] animate-in overflow-y-auto overscroll-contain rounded-t-xl border-t bg-background pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl duration-150 focus:outline-none motion-reduce:animate-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onReturnFocus();
          }}
        >
          <div className="flex items-center justify-between px-4">
            <Dialog.Title className="font-semibold text-base">
              <Trans>Add to document</Trans>
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" className="size-10 p-0">
                <XIcon className="size-4" />
                <span className="sr-only">
                  <Trans>Close</Trans>
                </span>
              </Button>
            </Dialog.Close>
          </div>
          {content}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
