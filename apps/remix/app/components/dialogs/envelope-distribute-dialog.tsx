import { useAnalytics } from '@documenso/lib/client-only/hooks/use-analytics';
import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentOrganisation } from '@documenso/lib/client-only/providers/organisation';
import { DO_NOT_INVALIDATE_QUERY_ON_MUTATION } from '@documenso/lib/constants/trpc';
import { AppError } from '@documenso/lib/errors/app-error';
import { extractDocumentAuthMethods } from '@documenso/lib/utils/document-auth';
import { getContentsMissingImages, resolveEnvelopeContentLimits } from '@documenso/lib/utils/envelope-content';
import { hasOverlappingFields } from '@documenso/lib/utils/fields-overlap';
import { getRecipientsWithMissingFields, hasDocumentRecipientAuth } from '@documenso/lib/utils/recipients';
import { zEmail } from '@documenso/lib/utils/zod';
import { trpc, trpc as trpcReact } from '@documenso/trpc/react';
import { DocumentSendEmailMessageHelper } from '@documenso/ui/components/document/document-send-email-message-helper';
import { cn } from '@documenso/ui/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@documenso/ui/primitives/dialog';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { SpinnerBox } from '@documenso/ui/primitives/spinner';
import { Tabs, TabsList, TabsTrigger } from '@documenso/ui/primitives/tabs';
import { Textarea } from '@documenso/ui/primitives/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { DocumentDistributionMethod, DocumentStatus, EnvelopeType } from '@prisma/client';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangleIcon, InfoIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { match } from 'ts-pattern';
import * as z from 'zod';
import { getDistributeErrorMessage } from '~/utils/toast-error-messages';

export type EnvelopeDistributeDialogProps = {
  onDistribute?: () => Promise<void>;
  documentRootPath: string;
  trigger?: React.ReactNode;
};

export const ZEnvelopeDistributeFormSchema = z.object({
  meta: z.object({
    emailId: z.string().nullable(),
    emailReplyTo: z.preprocess((val) => (val === '' ? undefined : val), zEmail().optional()),
    subject: z.string(),
    message: z.string(),
    distributionMethod: z.nativeEnum(DocumentDistributionMethod).optional().default(DocumentDistributionMethod.EMAIL),
  }),
});

export type TEnvelopeDistributeFormSchema = z.infer<typeof ZEnvelopeDistributeFormSchema>;

export const EnvelopeDistributeDialog = ({
  trigger,
  documentRootPath,
  onDistribute,
}: EnvelopeDistributeDialogProps) => {
  const organisation = useCurrentOrganisation();

  const { envelope, syncEnvelope, isAutosaving, autosaveError } = useCurrentEnvelopeEditor();

  const { toast } = useToast();
  const { t, i18n } = useLingui();
  const navigate = useNavigate();
  const analytics = useAnalytics();

  const [isOpen, setIsOpen] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const { mutateAsync: distributeEnvelope } = trpcReact.envelope.distribute.useMutation();

  const form = useForm<TEnvelopeDistributeFormSchema>({
    defaultValues: {
      meta: {
        emailId: envelope.documentMeta?.emailId ?? null,
        emailReplyTo: envelope.documentMeta?.emailReplyTo || undefined,
        subject: envelope.documentMeta?.subject ?? '',
        message: envelope.documentMeta?.message ?? '',
        distributionMethod: envelope.documentMeta?.distributionMethod || DocumentDistributionMethod.EMAIL,
      },
    },
    resolver: zodResolver(ZEnvelopeDistributeFormSchema),
  });

  const {
    handleSubmit,
    setValue,
    watch,
    formState: { isSubmitting },
  } = form;

  const { data: emailData, isLoading: isLoadingEmails } = trpc.enterprise.organisation.email.find.useQuery(
    {
      organisationId: organisation.id,
      perPage: 100,
    },
    {
      ...DO_NOT_INVALIDATE_QUERY_ON_MUTATION,
    },
  );

  const emails = emailData?.data || [];

  const distributionMethod = watch('meta.distributionMethod');

  const recipientsWithIndex = useMemo(
    () =>
      envelope.recipients.map((recipient, index) => ({
        ...recipient,
        index,
      })),
    [envelope.recipients],
  );

  const recipientsMissingSignatureFields = useMemo(
    () => getRecipientsWithMissingFields(recipientsWithIndex, envelope.fields),
    [recipientsWithIndex, envelope.fields],
  );

  /**
   * List of recipients who must have an email due to having auth enabled.
   */
  const recipientsMissingRequiredEmail = useMemo(() => {
    return recipientsWithIndex.filter((recipient) => {
      const auth = extractDocumentAuthMethods({
        documentAuth: envelope.authOptions,
        recipientAuth: recipient.authOptions,
      });

      return (
        (auth.recipientAccessAuthRequired || auth.recipientActionAuthRequired) &&
        recipient.identifierType === 'email' &&
        !recipient.identifierValue
      );
    });
  }, [recipientsWithIndex, envelope.authOptions]);

  const phoneRecipients = useMemo(
    () => recipientsWithIndex.filter((recipient) => recipient.identifierType === 'phone'),
    [recipientsWithIndex],
  );

  /**
   * Recipient auth needs an email, so any auth on the document blocks every phone recipient.
   */
  const phoneRecipientsBlockedByAuth = useMemo(() => {
    const hasRecipientAuth = hasDocumentRecipientAuth({
      documentAuthOptions: envelope.authOptions,
      recipients: envelope.recipients,
    });

    return hasRecipientAuth ? phoneRecipients : [];
  }, [phoneRecipients, envelope.recipients, envelope.authOptions]);

  const recipientsWithDisallowedIdentifier = useMemo(
    () =>
      recipientsWithIndex.filter(
        (recipient) => !envelope.documentMeta.allowedRecipientIdentifiers.includes(recipient.identifierType),
      ),
    [recipientsWithIndex, envelope.documentMeta.allowedRecipientIdentifiers],
  );

  /**
   * Whether any fields significantly overlap each other. This is surfaced as a
   * non-blocking warning since overlapping fields still allow sending, but can
   * complicate the signing process or cause fields to behave unexpectedly.
   */
  const hasOverlappingEnvelopeFields = useMemo(
    () =>
      hasOverlappingFields(
        envelope.fields.map((field) => ({
          id: field.id,
          envelopeItemId: field.envelopeItemId,
          page: field.page,
          positionX: Number(field.positionX),
          positionY: Number(field.positionY),
          width: Number(field.width),
          height: Number(field.height),
        })),
      ),
    [envelope.fields],
  );

  const contentsMissingImages = useMemo(() => getContentsMissingImages(envelope.contents), [envelope.contents]);

  // An envelope can exceed the plan's content limit without being edited, e.g.
  // after the plan was lowered, so it is reported here rather than failing the send.
  const contentLimits = useMemo(
    () =>
      resolveEnvelopeContentLimits(
        envelope.contents.map((content) => content.contentMeta.type),
        organisation.organisationClaim,
      ),
    [envelope.contents, organisation.organisationClaim],
  );

  const invalidEnvelopeCode = useMemo(() => {
    if (recipientsMissingSignatureFields.length > 0) {
      return 'MISSING_SIGNATURES';
    }

    if (envelope.recipients.length === 0) {
      return 'MISSING_RECIPIENTS';
    }

    if (recipientsMissingRequiredEmail.length > 0) {
      return 'MISSING_REQUIRED_EMAIL';
    }

    if (recipientsWithDisallowedIdentifier.length > 0) {
      return 'RECIPIENT_IDENTIFIER_NOT_ALLOWED';
    }

    if (phoneRecipientsBlockedByAuth.length > 0) {
      return 'PHONE_RECIPIENTS_WITH_AUTH';
    }

    if (contentsMissingImages.length > 0) {
      return 'MISSING_CONTENT_IMAGES';
    }

    if (contentLimits.isContentLimitExceeded) {
      return 'ENVELOPE_CONTENT_LIMIT_EXCEEDED';
    }

    if (contentLimits.isImageLimitExceeded) {
      return 'ENVELOPE_CONTENT_IMAGE_LIMIT_EXCEEDED';
    }

    return null;
  }, [
    envelope.recipients,
    recipientsMissingRequiredEmail,
    recipientsWithDisallowedIdentifier,
    phoneRecipientsBlockedByAuth,
    recipientsMissingSignatureFields,
    contentsMissingImages,
    contentLimits,
  ]);

  const onFormSubmit = async ({ meta }: TEnvelopeDistributeFormSchema) => {
    try {
      await distributeEnvelope({ envelopeId: envelope.id, meta });

      await onDistribute?.();

      let redirectPath = `${documentRootPath}/${envelope.id}`;

      // Phone recipients aren't notified, so their links have to be copied either way.
      if (meta.distributionMethod === DocumentDistributionMethod.NONE || phoneRecipients.length > 0) {
        redirectPath += '?action=copy-links';
      }

      await navigate(redirectPath);

      toast({
        title: t`Envelope distributed`,
        description: t`Your envelope has been distributed successfully.`,
        duration: 5000,
      });

      setIsOpen(false);
    } catch (err) {
      const error = AppError.parseError(err);

      analytics.captureException(err, {
        source: 'editor',
        location: 'distribute_document',
        envelopeId: envelope.id,
      });

      const errorMessage = getDistributeErrorMessage(error.code);

      toast({
        title: i18n._(errorMessage.title),
        description: i18n._(errorMessage.description),
        variant: 'destructive',
        duration: 7500,
      });
    }
  };

  const handleSync = async () => {
    if (isSyncing) {
      return;
    }

    setIsSyncing(true);

    try {
      await syncEnvelope();
    } catch (err) {
      console.error(err);
    }

    setIsSyncing(false);
  };

  useEffect(() => {
    // Default the distribution method tab to the envelope's configured setting.
    if (isOpen && envelope.documentMeta) {
      setValue('meta.distributionMethod', envelope.documentMeta.distributionMethod);
    }

    // Resync the whole envelope if the envelope is mid saving.
    if (isOpen && (isAutosaving || autosaveError)) {
      void handleSync();
    }
  }, [isOpen]);

  if (envelope.status !== DocumentStatus.DRAFT || envelope.type !== EnvelopeType.DOCUMENT) {
    return null;
  }

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>

      <DialogContent className="max-w-md" hideClose>
        <DialogHeader>
          <DialogTitle>
            <Trans>Send Document</Trans>
          </DialogTitle>

          <DialogDescription>
            <Trans>Recipients will be able to sign the document once sent</Trans>
          </DialogDescription>
        </DialogHeader>

        {!invalidEnvelopeCode || isSyncing ? (
          <Form {...form}>
            <form onSubmit={handleSubmit(onFormSubmit)}>
              <fieldset disabled={isSubmitting}>
                {hasOverlappingEnvelopeFields && (
                  <Alert variant="warning" className="mb-4 flex flex-row items-start gap-3">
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
                  </Alert>
                )}

                {distributionMethod === DocumentDistributionMethod.EMAIL && phoneRecipients.length > 0 && (
                  <Alert variant="warning" className="mb-4 flex flex-row items-start gap-3">
                    <AlertTriangleIcon className="mt-0.5 h-5 w-5 flex-shrink-0" />

                    <div className="flex flex-col gap-1">
                      <AlertTitle>
                        <Trans>Phone recipients won't be notified</Trans>
                      </AlertTitle>
                      <AlertDescription>
                        <Trans>
                          Nothing is sent to recipients identified by a phone number. Copy their signing links from the
                          document page and share them yourself.
                        </Trans>
                      </AlertDescription>
                    </div>
                  </Alert>
                )}

                <Tabs
                  onValueChange={(value) =>
                    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
                    setValue('meta.distributionMethod', value as DocumentDistributionMethod)
                  }
                  value={distributionMethod}
                  className="mb-2"
                >
                  <TabsList className="w-full">
                    <TabsTrigger className="w-full" value={DocumentDistributionMethod.EMAIL}>
                      <Trans>Email</Trans>
                    </TabsTrigger>
                    <TabsTrigger className="w-full" value={DocumentDistributionMethod.NONE}>
                      <Trans>None</Trans>
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <div
                  className={cn('min-h-72', {
                    'min-h-[23rem]': organisation.organisationClaim.flags.emailDomains,
                  })}
                >
                  <AnimatePresence initial={false} mode="wait">
                    {isSyncing ? (
                      <motion.div
                        key={'Flushing'}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.3 } }}
                        exit={{ opacity: 0, transition: { duration: 0.15 } }}
                      >
                        <SpinnerBox spinnerProps={{ size: 'sm' }} className="h-72" />
                      </motion.div>
                    ) : distributionMethod === DocumentDistributionMethod.EMAIL ? (
                      <motion.div
                        key={'Emails'}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.3 } }}
                        exit={{ opacity: 0, transition: { duration: 0.15 } }}
                      >
                        <Form {...form}>
                          <fieldset
                            className="mt-2 flex flex-col gap-y-4 rounded-lg"
                            disabled={form.formState.isSubmitting}
                          >
                            {organisation.organisationClaim.flags.emailDomains && (
                              <FormField
                                control={form.control}
                                name="meta.emailId"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>
                                      <Trans>Email Sender</Trans>
                                    </FormLabel>
                                    <FormControl>
                                      <Select
                                        {...field}
                                        value={field.value === null ? '-1' : field.value}
                                        onValueChange={(value) => field.onChange(value === '-1' ? null : value)}
                                      >
                                        <SelectTrigger loading={isLoadingEmails} className="bg-background">
                                          <SelectValue />
                                        </SelectTrigger>

                                        <SelectContent>
                                          {emails.map((email) => (
                                            <SelectItem key={email.id} value={email.id}>
                                              {email.email}
                                            </SelectItem>
                                          ))}

                                          <SelectItem value={'-1'}>Documenso</SelectItem>
                                        </SelectContent>
                                      </Select>
                                    </FormControl>

                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            )}

                            <FormField
                              control={form.control}
                              name="meta.emailReplyTo"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>
                                    <Trans>
                                      Reply To Email <span className="text-muted-foreground">(Optional)</span>
                                    </Trans>
                                  </FormLabel>

                                  <FormControl>
                                    <Input {...field} maxLength={254} />
                                  </FormControl>

                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name="meta.subject"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel>
                                    <Trans>
                                      Subject <span className="text-muted-foreground">(Optional)</span>
                                    </Trans>
                                  </FormLabel>

                                  <FormControl>
                                    <Input {...field} maxLength={255} />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />

                            <FormField
                              control={form.control}
                              name="meta.message"
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="flex flex-row items-center">
                                    <Trans>
                                      Message <span className="text-muted-foreground">(Optional)</span>
                                    </Trans>
                                    <Tooltip>
                                      <TooltipTrigger type="button">
                                        <InfoIcon className="mx-2 h-4 w-4" />
                                      </TooltipTrigger>
                                      <TooltipContent className="p-4 text-muted-foreground">
                                        <DocumentSendEmailMessageHelper />
                                      </TooltipContent>
                                    </Tooltip>
                                  </FormLabel>

                                  <FormControl>
                                    <Textarea
                                      className="mt-2 h-16 resize-none bg-background"
                                      {...field}
                                      maxLength={5000}
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </fieldset>
                        </Form>
                      </motion.div>
                    ) : distributionMethod === DocumentDistributionMethod.NONE ? (
                      <motion.div
                        key={'Links'}
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0, transition: { duration: 0.3 } }}
                        exit={{ opacity: 0, transition: { duration: 0.15 } }}
                        className="min-h-60 rounded-lg border"
                      >
                        <div className="py-24 text-center text-muted-foreground text-sm">
                          <p>
                            <Trans>We won't send anything to notify recipients.</Trans>
                          </p>

                          <p className="mt-2">
                            <Trans>
                              We will generate signing links for you, which you can send to the recipients through your
                              method of choice.
                            </Trans>
                          </p>
                        </div>
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </div>

                <DialogFooter>
                  <DialogClose asChild>
                    <Button type="button" variant="secondary" disabled={isSubmitting}>
                      <Trans>Cancel</Trans>
                    </Button>
                  </DialogClose>

                  <Button loading={isSubmitting} disabled={isSyncing} type="submit">
                    {distributionMethod === DocumentDistributionMethod.EMAIL ? (
                      <Trans>Send</Trans>
                    ) : (
                      <Trans>Generate Links</Trans>
                    )}
                  </Button>
                </DialogFooter>
              </fieldset>
            </form>
          </Form>
        ) : (
          <>
            <Alert variant="warning">
              {match(invalidEnvelopeCode)
                .with('MISSING_RECIPIENTS', () => (
                  <AlertDescription>
                    <Trans>You need at least one recipient to send a document</Trans>
                  </AlertDescription>
                ))
                .with('MISSING_SIGNATURES', () => (
                  <AlertDescription>
                    <Trans>The following signers are missing signature fields:</Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {recipientsMissingSignatureFields.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.identifierValue || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .with('MISSING_REQUIRED_EMAIL', () => (
                  <AlertDescription>
                    <Trans>The following recipients require an email address:</Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {recipientsMissingRequiredEmail.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.identifierValue || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .with('RECIPIENT_IDENTIFIER_NOT_ALLOWED', () => (
                  <AlertDescription>
                    <Trans>
                      The document settings don't allow the identifier used by the following recipients. Change the
                      recipients, or the allowed recipient identifiers in the document settings:
                    </Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {recipientsWithDisallowedIdentifier.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.identifierValue || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .with('PHONE_RECIPIENTS_WITH_AUTH', () => (
                  <AlertDescription>
                    <Trans>
                      Recipient authentication needs an email, so it can't be used on a document with phone recipients.
                      Remove the authentication, or change the following recipients to email:
                    </Trans>

                    <ul className="mt-1 ml-2 list-inside list-disc">
                      {phoneRecipientsBlockedByAuth.map((recipient) => (
                        <li key={recipient.id}>
                          {recipient.identifierValue || recipient.name || t`Recipient ${recipient.index + 1}`}
                        </li>
                      ))}
                    </ul>
                  </AlertDescription>
                ))
                .with('MISSING_CONTENT_IMAGES', () => (
                  <AlertDescription>
                    <Plural
                      value={contentsMissingImages.length}
                      one="An image content has no image. Upload an image for it, or remove it."
                      other="# image contents have no image. Upload an image for each, or remove them."
                    />
                  </AlertDescription>
                ))
                .with('ENVELOPE_CONTENT_LIMIT_EXCEEDED', () => (
                  <AlertDescription>
                    <Plural
                      value={contentLimits.contentLimit}
                      one="This envelope cannot have more than # content item. Remove some, or contact support if you need more."
                      other="This envelope cannot have more than # content items. Remove some, or contact support if you need more."
                    />
                  </AlertDescription>
                ))
                .with('ENVELOPE_CONTENT_IMAGE_LIMIT_EXCEEDED', () => (
                  <AlertDescription>
                    <Plural
                      value={contentLimits.imageLimit}
                      one="This envelope cannot have more than # image content item. Remove some, or contact support if you need more."
                      other="This envelope cannot have more than # image content items. Remove some, or contact support if you need more."
                    />
                  </AlertDescription>
                ))
                .exhaustive()}
            </Alert>

            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="secondary">
                  <Trans>Close</Trans>
                </Button>
              </DialogClose>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
