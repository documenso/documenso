import { useDebouncedValue } from '@documenso/lib/client-only/hooks/use-debounced-value';
import {
  type TEditorRecipientsFormSchema,
  updateEditorSigners,
} from '@documenso/lib/client-only/hooks/use-editor-recipients';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import type { TRecipientIdentifierType } from '@documenso/lib/types/recipient-identifier';
import {
  extractRecipientToNewStep,
  getLastLockedStepIndex,
  groupRecipientsBySigningOrder,
  isSigningOrderFrozen,
  mergeSteps,
  moveRecipientToStep,
  normalizeGroupedSigningOrders,
  reorderStep,
  ungroupStep,
} from '@documenso/lib/utils/recipient-groups';
import { canEditorRecipientBeModified, isAssistantLastSigner } from '@documenso/lib/utils/recipients';
import { trpc } from '@documenso/trpc/react';
import type { RecipientAutoCompleteOption } from '@documenso/ui/components/recipient/recipient-autocomplete-input';
import { Badge } from '@documenso/ui/primitives/badge';
import { useToast } from '@documenso/ui/primitives/use-toast';
import type { BeforeCapture, DropResult } from '@hello-pangea/dnd';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { Trans, useLingui } from '@lingui/react/macro';
import { DocumentSigningOrder, RecipientRole } from '@prisma/client';
import { useCallback, useMemo, useState } from 'react';

import { useCspNonce } from '~/utils/nonce';

import { RecipientRow } from './recipient-row';
import { type DraggingType, RecipientStepCard } from './recipient-step-card';

type TEditorSigner = TEditorRecipientsFormSchema['signers'][number];

export type RecipientStepListProps = {
  showAdvancedSettings: boolean;
  hasPhoneRecipient: boolean;
  hasRecipientAuth: boolean;
};

export const RecipientStepList = ({
  showAdvancedSettings,
  hasPhoneRecipient,
  hasRecipientAuth,
}: RecipientStepListProps) => {
  const { t } = useLingui();
  const { toast } = useToast();
  const cspNonce = useCspNonce();

  const { envelope, editorRecipients, isEmbedded, isCscMode } = useCurrentEnvelopeEditor();
  const { form } = editorRecipients;

  // Signing groups are an SES feature: TSP (AES/QES) signatures must be
  // strictly sequential, so on CSC instances the group affordances (card
  // combine, row-to-card join) are disabled while step reordering and
  // ungrouping of invalid API-created state stay available.
  const isGroupingEnabled = !isCscMode;

  const [draggingType, setDraggingType] = useState<DraggingType>(null);
  const [recipientSearchQuery, setRecipientSearchQuery] = useState('');
  const [recipientSearchIdentifierType, setRecipientSearchIdentifierType] = useState<TRecipientIdentifierType>();

  const debouncedRecipientSearchQuery = useDebouncedValue(recipientSearchQuery, 500);

  const { data: recipientSuggestionsData, isLoading } = trpc.recipient.suggestions.find.useQuery(
    {
      query: debouncedRecipientSearchQuery,
      identifierType: recipientSearchIdentifierType,
    },
    {
      enabled: debouncedRecipientSearchQuery.length > 1 && !isEmbedded,
      retry: false,
    },
  );

  const recipientSuggestions = recipientSuggestionsData?.results || [];

  const watchedSigners = form.watch('signers');
  const isSequential = form.watch('signingOrder') === DocumentSigningOrder.SEQUENTIAL;
  const { isSubmitting } = form.formState;

  const { steps, ccRecipients } = useMemo(() => groupRecipientsBySigningOrder(watchedSigners), [watchedSigners]);

  // Signing is sequential, so anyone who has already acted is at or before the
  // current step. Those steps hold persisted orders that cannot be rewritten,
  // so ordering is locked up to and including the last of them; everything
  // after can still be rearranged freely.
  const lastLockedStepIndex = useMemo(
    () => getLastLockedStepIndex(steps, (signer) => canEditorRecipientBeModified(envelope, signer.id)),
    [steps, envelope],
  );

  const isOrderingFrozen = useMemo(
    () => isSigningOrderFrozen(steps, (signer) => canEditorRecipientBeModified(envelope, signer.id)),
    [steps, envelope],
  );

  const isRemoveDisabled = watchedSigners.length === 1;

  const allowedIdentifierTypes = envelope.documentMeta.allowedRecipientIdentifiers;
  const isIdentifierTypeSelectable =
    allowedIdentifierTypes.includes('email') && allowedIdentifierTypes.includes('phone');

  const flatIndexByFormId = useMemo(
    () => new Map(watchedSigners.map((signer, index) => [signer.formId, index])),
    [watchedSigners],
  );

  const canSignerBeModified = useCallback(
    (signer: TEditorSigner) => canEditorRecipientBeModified(envelope, signer.id),
    [envelope],
  );

  const applySigners = useCallback(
    (updatedSigners: TEditorSigner[], options: { warnWhenAssistantLast?: boolean } = {}) => {
      const { warnWhenAssistantLast = true } = options;

      updateEditorSigners(form, updatedSigners);

      if (warnWhenAssistantLast && isAssistantLastSigner(updatedSigners)) {
        toast({
          title: t`Warning: Assistant as last signer`,
          description: t`Having an assistant as the last signer means they will be unable to take any action as there are no subsequent signers to assist.`,
        });
      }

      void form.trigger('signers');
    },
    [form, t, toast],
  );

  const handleRoleChange = useCallback(
    (signerIndex: number, role: RecipientRole) => {
      const currentSigners = form.getValues('signers');
      const signingOrder = form.getValues('signingOrder');

      if (role === RecipientRole.ASSISTANT && signingOrder === DocumentSigningOrder.PARALLEL) {
        form.setValue('signingOrder', DocumentSigningOrder.SEQUENTIAL, {
          shouldValidate: true,
          shouldDirty: true,
        });

        toast({
          title: t`Signing order is enabled.`,
          description: t`You cannot add assistants when signing order is disabled.`,
          variant: 'destructive',
        });

        return;
      }

      const updatedSigners = normalizeGroupedSigningOrders(
        currentSigners.map((signer, index) => ({
          ...signer,
          role: index === signerIndex ? role : signer.role,
        })),
        canSignerBeModified,
      );

      applySigners(updatedSigners, { warnWhenAssistantLast: role === RecipientRole.ASSISTANT });
    },
    [form, toast, t, canSignerBeModified, applySigners],
  );

  const handleRemove = useCallback(
    (signerIndex: number) => {
      const signer = form.getValues('signers')[signerIndex];

      if (!signer) {
        return;
      }

      if (!canSignerBeModified(signer)) {
        toast({
          title: t`Cannot remove signer`,
          description: t`This signer has already signed the document.`,
          variant: 'destructive',
        });

        return;
      }

      const updatedSigners = normalizeGroupedSigningOrders(
        form.getValues('signers').filter((s) => s.formId !== signer.formId),
        canSignerBeModified,
      );

      applySigners(updatedSigners, { warnWhenAssistantLast: false });
    },
    [form, toast, t, canSignerBeModified, applySigners],
  );

  const handleUngroup = useCallback(
    (stepIndex: number) => {
      applySigners(ungroupStep(form.getValues('signers'), stepIndex, canSignerBeModified));
    },
    [form, canSignerBeModified, applySigners],
  );

  const handleSearchQueryChange = useCallback((query: string, identifierType: TRecipientIdentifierType) => {
    setRecipientSearchQuery(query);
    setRecipientSearchIdentifierType(identifierType);
  }, []);

  const handleAutoCompleteSelect = useCallback(
    (signerIndex: number, suggestion: RecipientAutoCompleteOption) => {
      form.setValue(`signers.${signerIndex}.identifierValue`, suggestion.identifierValue, {
        shouldValidate: true,
        shouldDirty: true,
      });
      form.setValue(`signers.${signerIndex}.name`, suggestion.name || '', {
        shouldValidate: true,
        shouldDirty: true,
      });
    },
    [form],
  );

  const onBeforeCapture = useCallback((before: BeforeCapture) => {
    setDraggingType(before.draggableId.startsWith('step-') ? 'STEP' : 'RECIPIENT');
  }, []);

  const onDragEnd = useCallback(
    (result: DropResult) => {
      setDraggingType(null);

      const currentSigners = form.getValues('signers');

      // Drag-and-drop ids are anchored to the first member's formId so they
      // stay stable across reorders; resolve them back to step indexes here.
      const { steps: currentSteps } = groupRecipientsBySigningOrder(currentSigners);

      const findStepIndexByAnchor = (anchorFormId: string) =>
        currentSteps.findIndex((step) => step.members[0]?.formId === anchorFormId);

      if (result.type === 'STEP') {
        if (result.combine) {
          // Unreachable while combining is disabled, but kept as a guard so a
          // stray combine result can never form a group on a CSC envelope.
          if (!isGroupingEnabled) {
            return;
          }

          const targetStepIndex = findStepIndexByAnchor(result.combine.draggableId.slice('step-'.length));

          if (targetStepIndex === -1) {
            return;
          }

          applySigners(mergeSteps(currentSigners, result.source.index, targetStepIndex, canSignerBeModified));

          return;
        }

        if (result.destination) {
          applySigners(reorderStep(currentSigners, result.source.index, result.destination.index, canSignerBeModified));
        }

        return;
      }

      if (result.type === 'RECIPIENT' && result.destination) {
        const formId = result.draggableId.slice('recipient-'.length);
        const { droppableId } = result.destination;

        if (droppableId === 'gap-end') {
          applySigners(extractRecipientToNewStep(currentSigners, formId, currentSteps.length, canSignerBeModified));

          return;
        }

        if (droppableId.startsWith('gap-')) {
          const insertStepIndex = findStepIndexByAnchor(droppableId.slice('gap-'.length));

          if (insertStepIndex === -1) {
            return;
          }

          applySigners(extractRecipientToNewStep(currentSigners, formId, insertStepIndex, canSignerBeModified));

          return;
        }

        if (droppableId.startsWith('step-members-')) {
          // Unreachable while the card drop-zones are disabled, but kept as a
          // guard so a stray drop can never form a group on a CSC envelope.
          if (!isGroupingEnabled) {
            return;
          }

          const targetStepIndex = findStepIndexByAnchor(droppableId.slice('step-members-'.length));

          if (targetStepIndex === -1) {
            return;
          }

          applySigners(moveRecipientToStep(currentSigners, formId, targetStepIndex, canSignerBeModified));
        }
      }
    },
    [form, canSignerBeModified, applySigners, isGroupingEnabled],
  );

  const sharedRowProps = {
    showAdvancedSettings,
    isIdentifierTypeSelectable,
    hasPhoneRecipient,
    hasRecipientAuth,
    recipientSuggestions,
    isLoadingSuggestions: isLoading,
    onRoleChange: handleRoleChange,
    onRemove: handleRemove,
    onAutoCompleteSelect: handleAutoCompleteSelect,
    onSearchQueryChange: handleSearchQueryChange,
  };

  return (
    <div>
      {!showAdvancedSettings && !isSequential && (
        <div className="mb-1 flex flex-row gap-x-2 text-sm">
          <span className="w-full">
            {isIdentifierTypeSelectable ? (
              <Trans>Email or phone</Trans>
            ) : allowedIdentifierTypes.includes('email') ? (
              <Trans>Email</Trans>
            ) : (
              <Trans>Phone</Trans>
            )}
          </span>
          <span className="w-full">
            <Trans>Name</Trans>
          </span>
          <span className="w-[7.5rem] flex-shrink-0" />
        </div>
      )}

      {!isSequential ? (
        <div className="flex w-full flex-col">
          {watchedSigners.map((signer, index) => (
            <RecipientRow
              key={signer.formId}
              signerIndex={index}
              signer={signer}
              isSequential={false}
              isInputDisabled={false}
              canBeModified={canSignerBeModified(signer)}
              isRemoveDisabled={isRemoveDisabled}
              dragHandleProps={null}
              {...sharedRowProps}
            />
          ))}
        </div>
      ) : (
        <>
          <DragDropContext nonce={cspNonce} onBeforeCapture={onBeforeCapture} onDragEnd={onDragEnd}>
            <Droppable droppableId="recipient-steps" type="STEP" isCombineEnabled={isGroupingEnabled}>
              {(provided) => (
                <div {...provided.droppableProps} ref={provided.innerRef} className="flex w-full flex-col">
                  {steps.map((step, stepIndex) => {
                    const isStepLocked = isOrderingFrozen || stepIndex <= lastLockedStepIndex;

                    return (
                      <Draggable
                        key={`step-${step.members[0].formId}`}
                        draggableId={`step-${step.members[0].formId}`}
                        index={stepIndex}
                        isDragDisabled={isSubmitting || isStepLocked}
                      >
                        {(draggableProvided, draggableSnapshot) => (
                          <RecipientStepCard
                            stepIndex={stepIndex}
                            step={step}
                            isLastStep={stepIndex === steps.length - 1}
                            draggableProvided={draggableProvided}
                            draggableSnapshot={draggableSnapshot}
                            draggingType={draggingType}
                            isGroupingEnabled={isGroupingEnabled}
                            isStepLocked={isStepLocked}
                            isRemoveDisabled={isRemoveDisabled}
                            flatIndexByFormId={flatIndexByFormId}
                            canSignerBeModified={canSignerBeModified}
                            isSubmitting={isSubmitting}
                            onUngroup={handleUngroup}
                            rowProps={sharedRowProps}
                          />
                        )}
                      </Draggable>
                    );
                  })}

                  {provided.placeholder}
                </div>
              )}
            </Droppable>
          </DragDropContext>

          {ccRecipients.length > 0 && (
            <div className="my-1 rounded-lg border px-3 py-1.5">
              <Badge variant="neutral" size="small">
                <Trans>Receives Copy</Trans>
              </Badge>

              {ccRecipients.map((signer) => (
                <div key={signer.formId} className="my-1">
                  <RecipientRow
                    signerIndex={flatIndexByFormId.get(signer.formId) ?? -1}
                    signer={signer}
                    isSequential={true}
                    isInputDisabled={false}
                    canBeModified={canSignerBeModified(signer)}
                    isRemoveDisabled={isRemoveDisabled}
                    dragHandleProps={null}
                    {...sharedRowProps}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
