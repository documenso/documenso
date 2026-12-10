import type { TEditorRecipientsFormSchema } from '@documenso/lib/client-only/hooks/use-editor-recipients';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import type { TRecipientIdentifierType } from '@documenso/lib/types/recipient-identifier';
import { isCcRecipient } from '@documenso/lib/utils/recipients';
import { RecipientActionAuthSelect } from '@documenso/ui/components/recipient/recipient-action-auth-select';
import {
  RecipientAutoCompleteInput,
  type RecipientAutoCompleteOption,
} from '@documenso/ui/components/recipient/recipient-autocomplete-input';
import { RecipientRoleSelect } from '@documenso/ui/components/recipient/recipient-role-select';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { FormControl, FormField, FormItem, FormMessage } from '@documenso/ui/primitives/form/form';
import type { DraggableProvidedDragHandleProps } from '@hello-pangea/dnd';
import { Trans, useLingui } from '@lingui/react/macro';
import { EnvelopeType, type RecipientRole } from '@prisma/client';
import { CheckIcon, ChevronDownIcon, GripVerticalIcon, MailIcon, PhoneIcon, TrashIcon } from 'lucide-react';
import { memo } from 'react';
import { useFormContext } from 'react-hook-form';

type TEditorSigner = TEditorRecipientsFormSchema['signers'][number];

export type RecipientRowProps = {
  signerIndex: number;
  signer: TEditorSigner;
  isSequential: boolean;
  isInputDisabled: boolean;
  canBeModified: boolean;
  isRemoveDisabled: boolean;
  showAdvancedSettings: boolean;
  isIdentifierTypeSelectable: boolean;
  /**
   * Recipient auth needs an email, so the whole document can't use it while any recipient is a phone.
   */
  hasPhoneRecipient: boolean;
  hasRecipientAuth: boolean;
  dragHandleProps?: DraggableProvidedDragHandleProps | null;
  recipientSuggestions: RecipientAutoCompleteOption[];
  isLoadingSuggestions: boolean;
  onRoleChange: (signerIndex: number, role: RecipientRole) => void;
  onRemove: (signerIndex: number) => void;
  onAutoCompleteSelect: (signerIndex: number, suggestion: RecipientAutoCompleteOption) => void;
  onSearchQueryChange: (query: string, identifierType: TRecipientIdentifierType) => void;
};

const RecipientRowInner = ({
  signerIndex,
  signer,
  isSequential,
  isInputDisabled,
  canBeModified,
  isRemoveDisabled,
  showAdvancedSettings,
  isIdentifierTypeSelectable,
  hasPhoneRecipient,
  hasRecipientAuth,
  dragHandleProps,
  recipientSuggestions,
  isLoadingSuggestions,
  onRoleChange,
  onRemove,
  onAutoCompleteSelect,
  onSearchQueryChange,
}: RecipientRowProps) => {
  const { t } = useLingui();

  const { envelope, editorConfig } = useCurrentEnvelopeEditor();
  const organisation = useCurrentOrganisation();

  const form = useFormContext<TEditorRecipientsFormSchema>();

  const { isSubmitting } = form.formState;

  const isDirectRecipient =
    envelope.type === EnvelopeType.TEMPLATE &&
    envelope.directLink !== null &&
    signer.id === envelope.directLink.directTemplateRecipientId;

  const isFieldDisabled = isInputDisabled || isSubmitting || !canBeModified;

  const isPhoneIdentifier = signer.identifierType === 'phone';
  const identifierLabel = isPhoneIdentifier ? t`Phone` : t`Email`;
  const IdentifierIcon = isPhoneIdentifier ? PhoneIcon : MailIcon;

  const rowErrors = form.formState.errors.signers?.[signerIndex];

  const hasAuthConflict = hasRecipientAuth && isPhoneIdentifier;
  const hasRowError = Boolean(rowErrors) || hasAuthConflict;
  const hasIdentifierError = Boolean(rowErrors?.identifierValue) || hasAuthConflict;

  return (
    <fieldset data-native-id={signer.id} disabled={isSubmitting || !canBeModified} className="py-1">
      <div className="flex flex-row items-center gap-x-2">
        {isSequential && !isCcRecipient(signer) && (
          <span
            {...(dragHandleProps ?? {})}
            data-testid="recipient-row-drag-handle"
            className={cn(
              'mt-auto -ml-1.5 flex h-10 w-8 flex-shrink-0 cursor-grab items-center justify-center rounded-md hover:bg-foreground/5 active:cursor-grabbing',
              {
                'mb-6': hasRowError,
                'cursor-default hover:bg-transparent': !dragHandleProps,
              },
            )}
          >
            <GripVerticalIcon
              className={cn('h-5 w-5 flex-shrink-0 opacity-40', {
                'opacity-10': !dragHandleProps,
              })}
            />
          </span>
        )}

        <FormField
          control={form.control}
          name={`signers.${signerIndex}.identifierValue`}
          render={({ field }) => (
            <FormItem
              className={cn('relative w-full', {
                'mb-6': hasRowError && !hasIdentifierError,
              })}
            >
              <div className="relative">
                <FormControl>
                  <RecipientAutoCompleteInput
                    type={isPhoneIdentifier ? 'tel' : 'email'}
                    aria-label={identifierLabel}
                    placeholder={identifierLabel}
                    className={cn({
                      'pr-24': isIdentifierTypeSelectable,
                    })}
                    value={field.value}
                    disabled={isFieldDisabled || isDirectRecipient}
                    options={recipientSuggestions}
                    onSelect={(suggestion) => onAutoCompleteSelect(signerIndex, suggestion)}
                    onSearchQueryChange={(query) => {
                      field.onChange(query);
                      onSearchQueryChange(query, signer.identifierType);
                    }}
                    loading={isLoadingSuggestions}
                    data-testid="signer-email-input"
                    maxLength={254}
                  />
                </FormControl>

                {isIdentifierTypeSelectable && (
                  <FormField
                    control={form.control}
                    name={`signers.${signerIndex}.identifierType`}
                    render={({ field: typeField }) => (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild disabled={isFieldDisabled || isDirectRecipient}>
                          <button
                            type="button"
                            className="absolute inset-y-0 right-1.5 my-auto flex h-7 items-center gap-x-1 rounded-md border bg-background px-2 text-foreground text-xs hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                            aria-label={t`Recipient identifier type`}
                            data-testid="signer-identifier-mode-select"
                          >
                            <IdentifierIcon className="h-3.5 w-3.5" />
                            {identifierLabel}
                            <ChevronDownIcon className="h-3.5 w-3.5 opacity-50" />
                          </button>
                        </DropdownMenuTrigger>

                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuLabel className="font-normal text-muted-foreground text-xs">
                            <Trans>Identify this recipient by</Trans>
                          </DropdownMenuLabel>

                          <DropdownMenuItem
                            onSelect={() => {
                              typeField.onChange('email');
                              void form.trigger(`signers.${signerIndex}.identifierValue`);
                            }}
                          >
                            <MailIcon className="mr-2 h-4 w-4" />
                            <Trans>Email</Trans>
                            {typeField.value === 'email' && <CheckIcon className="ml-auto h-4 w-4" />}
                          </DropdownMenuItem>

                          <DropdownMenuItem
                            onSelect={() => {
                              typeField.onChange('phone');
                              void form.trigger(`signers.${signerIndex}.identifierValue`);
                            }}
                          >
                            <PhoneIcon className="mr-2 h-4 w-4" />
                            <Trans>Phone</Trans>
                            {typeField.value === 'phone' && <CheckIcon className="ml-auto h-4 w-4" />}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  />
                )}
              </div>

              <FormMessage>
                {hasAuthConflict && (
                  <Trans>
                    Recipient authentication needs an email. Use an email, or remove the recipient authentication.
                  </Trans>
                )}
              </FormMessage>
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name={`signers.${signerIndex}.name`}
          render={({ field }) => (
            <FormItem
              className={cn('w-full', {
                'mb-6': hasRowError && !rowErrors?.name,
              })}
            >
              <FormControl>
                <RecipientAutoCompleteInput
                  type="text"
                  aria-label={t`Name`}
                  placeholder={t`Recipient ${signerIndex + 1}`}
                  {...field}
                  disabled={isFieldDisabled || isDirectRecipient}
                  options={recipientSuggestions}
                  onSelect={(suggestion) => onAutoCompleteSelect(signerIndex, suggestion)}
                  onSearchQueryChange={(query) => {
                    field.onChange(query);
                    onSearchQueryChange(query, signer.identifierType);
                  }}
                  loading={isLoadingSuggestions}
                  maxLength={255}
                />
              </FormControl>

              <FormMessage />
            </FormItem>
          )}
        />

        <FormField
          control={form.control}
          name={`signers.${signerIndex}.role`}
          render={({ field }) => (
            <FormItem
              className={cn('mt-auto w-fit', {
                'mb-6': hasRowError && !rowErrors?.role,
              })}
            >
              <FormControl>
                <RecipientRoleSelect
                  {...field}
                  hideAssistantRole={!editorConfig.recipients?.allowAssistantRole}
                  hideCCerRole={!editorConfig.recipients?.allowCCerRole}
                  hideViewerRole={!editorConfig.recipients?.allowViewerRole}
                  hideApproverRole={!editorConfig.recipients?.allowApproverRole}
                  isAssistantEnabled={isSequential}
                  onValueChange={(value) => {
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    onRoleChange(signerIndex, value as RecipientRole);
                  }}
                  disabled={isFieldDisabled}
                />
              </FormControl>

              <FormMessage />
            </FormItem>
          )}
        />

        <Button
          variant="ghost"
          className={cn('mt-auto px-2', {
            'mb-6': hasRowError,
          })}
          data-testid="remove-signer-button"
          disabled={isFieldDisabled || isRemoveDisabled || isDirectRecipient}
          onClick={() => onRemove(signerIndex)}
        >
          <TrashIcon className="h-4 w-4" />
        </Button>
      </div>

      {showAdvancedSettings && organisation.organisationClaim.flags.cfr21 && (
        <FormField
          control={form.control}
          name={`signers.${signerIndex}.actionAuth`}
          render={({ field }) => (
            <FormItem
              className={cn('mt-2 w-full', {
                'mb-6': rowErrors && !rowErrors.actionAuth,
                'pl-6': isSequential,
              })}
            >
              <FormControl>
                <RecipientActionAuthSelect
                  {...field}
                  onValueChange={field.onChange}
                  // Existing auth stays editable so it can be removed.
                  disabled={isFieldDisabled || (hasPhoneRecipient && field.value.length === 0)}
                />
              </FormControl>

              <FormMessage />
            </FormItem>
          )}
        />
      )}
    </fieldset>
  );
};

/**
 * Memoized: rows contain heavy inputs (autocomplete, role select) and would
 * otherwise re-render on every drag state change, making drags feel sluggish.
 * All callback props are stable (useCallback in the list) and `signer` object
 * identities only change when form values actually change.
 */
export const RecipientRow = memo(RecipientRowInner);
