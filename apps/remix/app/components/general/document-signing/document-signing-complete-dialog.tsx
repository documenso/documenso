import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { type TRecipientAccessAuth, ZDocumentAccessAuthSchema } from '@documenso/lib/types/document-auth';
import { ZNonEmptyRecipientIdentifierRequestSchema } from '@documenso/lib/types/recipient';
import {
  type TRecipientIdentifier,
  type TRecipientIdentifierType,
  ZRecipientIdentifierTypeSchema,
} from '@documenso/lib/types/recipient-identifier';
import { normalizeRecipientIdentifier } from '@documenso/lib/utils/recipients';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@documenso/ui/primitives/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@documenso/ui/primitives/select';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import type { Recipient } from '@prisma/client';
import { RecipientRole } from '@prisma/client';
import { MailIcon, PhoneIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { match } from 'ts-pattern';
import { z } from 'zod';

import { useEmbedSigningContext } from '~/components/embed/embed-signing-context';
import { AccessAuth2FAForm } from '~/components/general/document-signing/access-auth-2fa-form';
import { DocumentSigningDisclosure } from '~/components/general/document-signing/document-signing-disclosure';

import { getSigningCompletionErrorMessage } from '~/utils/toast-error-messages';

import { useRequiredDocumentSigningAuthContext } from './document-signing-auth-provider';

export type DocumentSigningCompleteDialogProps = {
  isSubmitting: boolean;
  documentTitle: string;
  /**
   * Whether the recipient has filled in everything needed to complete. Callers decide,
   * since V1 and V2 envelopes have different rules.
   */
  isComplete: boolean;
  fieldsValidated: () => void | Promise<void>;
  onSignatureComplete: (
    nextSigner?: TRecipientIdentifier & { name: string },
    accessAuthOptions?: TRecipientAccessAuth,
    directRecipient?: TRecipientIdentifier & { name: string },
  ) => void | Promise<void>;
  recipient: Pick<Recipient, 'name' | 'identifierValue' | 'role' | 'token'>;
  disabled?: boolean;
  allowDictateNextSigner?: boolean;
  defaultNextSigner?: TRecipientIdentifier & { name: string };
  canChooseNextSignerIdentifierType?: boolean;
  recipientPayload?: TRecipientIdentifier & { name: string };
  /**
   * For the signer's own identifier, which they enter when `recipientPayload` has none.
   */
  canChooseRecipientIdentifierType?: boolean;
  buttonSize?: 'sm' | 'lg';
  position?: 'start' | 'end' | 'center';
  disableNameInput?: boolean;

  /** When provided, replaces the confirmation form (and 2FA step) as the dialog body. */
  children?: ReactNode;

  onOpenChange?: (open: boolean) => void;
};

const ZIdentifierFormSchema = z
  .object({
    identifierType: ZRecipientIdentifierTypeSchema,
    identifierValue: z.string(),
  })
  .transform(normalizeRecipientIdentifier)
  .pipe(ZNonEmptyRecipientIdentifierRequestSchema);

const ZNextSignerFormSchema = z
  .object({
    name: z.string().min(1, 'Name is required'),
    accessAuthOptions: ZDocumentAccessAuthSchema.optional(),
  })
  .and(ZIdentifierFormSchema);

type TNextSignerFormSchema = z.infer<typeof ZNextSignerFormSchema>;

const ZDirectRecipientFormSchema = z
  .object({
    name: z.string(),
  })
  .and(ZIdentifierFormSchema);

type TDirectRecipientFormSchema = z.infer<typeof ZDirectRecipientFormSchema>;

export const DocumentSigningCompleteDialog = ({
  isSubmitting,
  documentTitle,
  isComplete,
  fieldsValidated,
  onSignatureComplete,
  recipient,
  disabled = false,
  allowDictateNextSigner = false,
  recipientPayload,
  canChooseRecipientIdentifierType = false,
  defaultNextSigner,
  canChooseNextSignerIdentifierType = false,
  buttonSize = 'lg',
  position,
  disableNameInput = false,
  children,
  onOpenChange,
}: DocumentSigningCompleteDialogProps) => {
  const analytics = useAnalytics();
  const { t, i18n } = useLingui();
  const { toast } = useToast();

  const [showDialog, setShowDialog] = useState(false);

  const [showTwoFactorForm, setShowTwoFactorForm] = useState(false);
  const [twoFactorValidationError, setTwoFactorValidationError] = useState<string | null>(null);

  const { derivedRecipientAccessAuth } = useRequiredDocumentSigningAuthContext();

  const { isNameLocked, isIdentifierLocked } = useEmbedSigningContext() || {};

  const canDictateNextSigner = allowDictateNextSigner && Boolean(defaultNextSigner);

  const form = useForm<TNextSignerFormSchema>({
    resolver: canDictateNextSigner ? zodResolver(ZNextSignerFormSchema) : undefined,
    defaultValues: {
      name: defaultNextSigner?.name ?? '',
      identifierType: defaultNextSigner?.identifierType ?? 'email',
      identifierValue: defaultNextSigner?.identifierValue ?? '',
    },
  });

  const recipientForm = useForm<TDirectRecipientFormSchema>({
    resolver: zodResolver(ZDirectRecipientFormSchema),
    values: {
      name: recipientPayload?.name ?? '',
      identifierType: recipientPayload?.identifierType ?? 'email',
      identifierValue: recipientPayload?.identifierValue ?? '',
    },
  });

  const nextSignerIdentifierType = form.watch('identifierType');
  const recipientIdentifierType = recipientForm.watch('identifierType');

  const completionRequires2FA = useMemo(
    () =>
      derivedRecipientAccessAuth.includes('TWO_FACTOR_AUTH') ||
      derivedRecipientAccessAuth.includes('EXTERNAL_TWO_FACTOR_AUTH'),
    [derivedRecipientAccessAuth],
  );

  const handleOpenChange = (open: boolean) => {
    if (form.formState.isSubmitting || !isComplete) {
      return;
    }

    if (open) {
      form.reset({
        name: defaultNextSigner?.name ?? '',
        identifierType: defaultNextSigner?.identifierType ?? 'email',
        identifierValue: defaultNextSigner?.identifierValue ?? '',
      });
    }

    setShowDialog(open);
    onOpenChange?.(open);
  };

  const onFormSubmit = async (data: TNextSignerFormSchema) => {
    try {
      let recipientOverridePayload: (TRecipientIdentifier & { name: string }) | undefined;

      if (recipientPayload && !recipientPayload.identifierValue) {
        const isFormValid = await recipientForm.trigger();

        if (!isFormValid) {
          return;
        }

        recipientOverridePayload = ZDirectRecipientFormSchema.parse(recipientForm.getValues());
      } else if (recipientPayload && !recipient.identifierValue) {
        // Form is hidden because we have an email or phone number (e.g. from embed context),
        // but the DB recipient doesn't have one yet — send the override.
        recipientOverridePayload = recipientPayload;
      }

      // Check if 2FA is required
      if (completionRequires2FA && !data.accessAuthOptions) {
        setShowTwoFactorForm(true);
        return;
      }

      const nextSigner =
        allowDictateNextSigner && data.name && data.identifierValue
          ? { name: data.name, identifierType: data.identifierType, identifierValue: data.identifierValue }
          : undefined;

      await onSignatureComplete(nextSigner, data.accessAuthOptions, recipientOverridePayload);
    } catch (error) {
      const err = AppError.parseError(error);

      if (AppErrorCode.TWO_FACTOR_AUTH_FAILED === err.code) {
        // This was a 2FA validation failure - show the 2FA dialog again with error
        form.setValue('accessAuthOptions', undefined);

        setTwoFactorValidationError('Invalid verification code. Please try again.');
        setShowTwoFactorForm(true);

        return;
      }

      if (AppErrorCode.TOO_MANY_REQUESTS === err.code && data.accessAuthOptions) {
        form.setValue('accessAuthOptions', undefined);

        setTwoFactorValidationError(t`Too many verification attempts. Please wait 15 minutes and try again.`);
        setShowTwoFactorForm(true);

        return;
      }

      analytics.captureException(error, {
        source: 'signing',
        location: 'complete_document',
      });

      // This dialog owns the completion error toast for every signing surface
      // so the user gets a specific, actionable message. Callers should run
      // their own side effects (e.g. embeds posting document-error) and
      // rethrow rather than toasting themselves.
      const toastMessage = getSigningCompletionErrorMessage(err.code);

      toast({
        title: i18n._(toastMessage.title),
        description: i18n._(toastMessage.description),
        variant: 'destructive',
      });
    }
  };

  const onTwoFactorFormSubmit = (validatedAuthOptions: TRecipientAccessAuth) => {
    form.setValue('accessAuthOptions', validatedAuthOptions);

    setShowTwoFactorForm(false);
    setTwoFactorValidationError(null);

    // Now trigger the form submission with auth options
    void form.handleSubmit(onFormSubmit)();
  };

  return (
    <Dialog open={showDialog} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button
          className="w-full"
          type="button"
          size={buttonSize}
          onClick={fieldsValidated}
          loading={isSubmitting}
          disabled={disabled}
        >
          {match({ isComplete, role: recipient.role })
            .with({ isComplete: false }, () => <Trans>Next Field</Trans>)
            .with({ isComplete: true, role: RecipientRole.APPROVER }, () => <Trans>Approve</Trans>)
            .with({ isComplete: true, role: RecipientRole.VIEWER }, () => <Trans>Mark as viewed</Trans>)
            .with({ isComplete: true }, () => <Trans>Complete</Trans>)
            .exhaustive()}
        </Button>
      </DialogTrigger>

      <DialogContent position={position}>
        <DialogHeader>
          <DialogTitle>
            <Trans>Are you sure?</Trans>
          </DialogTitle>
          <DialogDescription>
            <div className="max-w-[50ch] text-muted-foreground">
              {match(recipient.role)
                .with(RecipientRole.VIEWER, () => (
                  <span className="inline-flex flex-wrap">
                    <Trans>You are about to complete viewing the following document</Trans>
                  </span>
                ))
                .with(RecipientRole.SIGNER, () => (
                  <span className="inline-flex flex-wrap">
                    <Trans>You are about to complete signing the following document</Trans>
                  </span>
                ))
                .with(RecipientRole.APPROVER, () => (
                  <span className="inline-flex flex-wrap">
                    <Trans>You are about to complete approving the following document</Trans>
                  </span>
                ))
                .with(RecipientRole.ASSISTANT, () => (
                  <span className="inline-flex flex-wrap">
                    <Trans>You are about to complete assisting the following document</Trans>
                  </span>
                ))
                .with(RecipientRole.CC, () => null)
                .exhaustive()}
            </div>
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-border bg-muted/50 p-4 text-center">
          <p className="font-medium text-muted-foreground text-sm">{documentTitle}</p>
        </div>

        {match({ hasChildren: Boolean(children), showTwoFactorForm })
          .with({ hasChildren: true }, () => children)
          .with({ showTwoFactorForm: true }, () => (
            <AccessAuth2FAForm
              token={recipient.token}
              error={twoFactorValidationError}
              onSubmit={onTwoFactorFormSubmit}
            />
          ))
          .otherwise(() => (
            <fieldset disabled={form.formState.isSubmitting} className="border-none p-0">
              {recipientPayload && !recipientPayload.identifierValue && (
                <Form {...recipientForm}>
                  <div className="mb-4 flex flex-col gap-4">
                    <div className="flex flex-col gap-4 md:flex-row">
                      <FormField
                        control={recipientForm.control}
                        name="name"
                        render={({ field }) => (
                          <FormItem className="flex-1">
                            <FormLabel>
                              <Trans>Your Name</Trans>
                            </FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                className="mt-2"
                                placeholder={t`Enter your name`}
                                disabled={isNameLocked || disableNameInput}
                              />
                            </FormControl>

                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={recipientForm.control}
                        name="identifierValue"
                        render={({ field }) => (
                          <FormItem className="flex-1">
                            <FormLabel>
                              {recipientIdentifierType === 'phone' ? (
                                <Trans>Your Phone</Trans>
                              ) : (
                                <Trans>Your Email</Trans>
                              )}
                            </FormLabel>
                            <div className="mt-2 flex gap-2">
                              {canChooseRecipientIdentifierType && (
                                <IdentifierTypeSelect
                                  value={recipientIdentifierType}
                                  onValueChange={(type) => {
                                    recipientForm.setValue('identifierType', type);
                                    recipientForm.setValue('identifierValue', '');
                                    recipientForm.clearErrors('identifierValue');
                                  }}
                                />
                              )}

                              <FormControl>
                                <Input
                                  {...field}
                                  type={recipientIdentifierType === 'phone' ? 'tel' : 'email'}
                                  placeholder={
                                    recipientIdentifierType === 'phone'
                                      ? t`Enter your phone number`
                                      : t`Enter your email`
                                  }
                                  disabled={!!field.value && isIdentifierLocked}
                                />
                              </FormControl>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                </Form>
              )}

              <Form {...form}>
                <form onSubmit={form.handleSubmit(onFormSubmit)}>
                  {canDictateNextSigner && (
                    <div className="mb-4 flex flex-col gap-4">
                      <div className="flex flex-col gap-4 md:flex-row">
                        <FormField
                          control={form.control}
                          name="name"
                          render={({ field }) => (
                            <FormItem className="flex-1">
                              <FormLabel>
                                <Trans>Next Recipient Name</Trans>
                              </FormLabel>
                              <FormControl>
                                <Input {...field} className="mt-2" placeholder={t`Enter the next signer's name`} />
                              </FormControl>

                              <FormMessage />
                            </FormItem>
                          )}
                        />

                        <FormField
                          control={form.control}
                          name="identifierValue"
                          render={({ field }) => (
                            <FormItem className="flex-1">
                              <FormLabel>
                                {nextSignerIdentifierType === 'phone' ? (
                                  <Trans>Next Recipient Phone</Trans>
                                ) : (
                                  <Trans>Next Recipient Email</Trans>
                                )}
                              </FormLabel>
                              <div className="mt-2 flex gap-2">
                                {canChooseNextSignerIdentifierType && (
                                  <IdentifierTypeSelect
                                    value={nextSignerIdentifierType}
                                    onValueChange={(type) => {
                                      form.setValue('identifierType', type);
                                      form.setValue('identifierValue', '');
                                      form.clearErrors('identifierValue');
                                    }}
                                  />
                                )}

                                <FormControl>
                                  <Input
                                    {...field}
                                    type={nextSignerIdentifierType === 'phone' ? 'tel' : 'email'}
                                    placeholder={
                                      nextSignerIdentifierType === 'phone'
                                        ? t`Enter the next signer's phone number`
                                        : t`Enter the next signer's email`
                                    }
                                  />
                                </FormControl>
                              </div>
                              <FormMessage />
                            </FormItem>
                          )}
                        />
                      </div>
                    </div>
                  )}

                  <DocumentSigningDisclosure />

                  <DialogFooter className="mt-4">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setShowDialog(false)}
                      disabled={form.formState.isSubmitting}
                    >
                      <Trans>Cancel</Trans>
                    </Button>

                    <Button type="submit" disabled={!isComplete} loading={form.formState.isSubmitting}>
                      {match(recipient.role)
                        .with(RecipientRole.VIEWER, () => <Trans>Mark as Viewed</Trans>)
                        .with(RecipientRole.SIGNER, () => <Trans>Sign</Trans>)
                        .with(RecipientRole.APPROVER, () => <Trans>Approve</Trans>)
                        .with(RecipientRole.CC, () => <Trans>Mark as Viewed</Trans>)
                        .with(RecipientRole.ASSISTANT, () => <Trans>Complete</Trans>)
                        .exhaustive()}
                    </Button>
                  </DialogFooter>
                </form>
              </Form>
            </fieldset>
          ))}
      </DialogContent>
    </Dialog>
  );
};

type IdentifierTypeSelectProps = {
  value: TRecipientIdentifierType;
  onValueChange: (type: TRecipientIdentifierType) => void;
};

const IdentifierTypeSelect = ({ value, onValueChange }: IdentifierTypeSelectProps) => {
  const { t } = useLingui();

  return (
    <Select value={value} onValueChange={(type) => onValueChange(ZRecipientIdentifierTypeSchema.parse(type))}>
      <SelectTrigger className="w-[50px] shrink-0 bg-background p-2" aria-label={t`Identifier type`}>
        {value === 'phone' ? <PhoneIcon className="h-4 w-4" /> : <MailIcon className="h-4 w-4" />}
      </SelectTrigger>

      <SelectContent align="start">
        <SelectItem value="email">
          <Trans>Email</Trans>
        </SelectItem>

        <SelectItem value="phone">
          <Trans>Phone</Trans>
        </SelectItem>
      </SelectContent>
    </Select>
  );
};
