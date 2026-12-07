import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import type { TRecipientAccessAuth } from '@documenso/lib/types/document-auth';
import { trpc } from '@documenso/trpc/react';
import { cn } from '@documenso/ui/lib/utils';
import { Alert } from '@documenso/ui/primitives/alert';
import { Button } from '@documenso/ui/primitives/button';
import { Form, FormField, FormItem } from '@documenso/ui/primitives/form/form';
import { PinInput, PinInputGroup, PinInputSlot } from '@documenso/ui/primitives/pin-input';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { ArrowLeftIcon, KeyIcon, MailIcon, SmartphoneIcon } from 'lucide-react';
import { DateTime } from 'luxon';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { match } from 'ts-pattern';
import { z } from 'zod';

import { useRequiredDocumentSigningAuthContext } from './document-signing-auth-provider';

type FormStep = 'method-selection' | 'code-input';
type TwoFactorMethod = 'email' | 'authenticator' | 'external';
type ExternalCodeError = 'not-sent' | 'too-many-requests';

const ZAccessAuth2FAFormSchema = z.object({
  token: z.string().length(6, { message: 'Token must be 6 characters long' }),
});

type TAccessAuth2FAFormSchema = z.infer<typeof ZAccessAuth2FAFormSchema>;

export type AccessAuth2FAFormProps = {
  onSubmit: (accessAuthOptions: TRecipientAccessAuth) => void;
  token: string;
  error?: string | null;
};

export const AccessAuth2FAForm = ({ onSubmit, token, error }: AccessAuth2FAFormProps) => {
  const { user, derivedRecipientAccessAuth } = useRequiredDocumentSigningAuthContext();

  const allowsTwoFactorAuth = derivedRecipientAccessAuth.includes('TWO_FACTOR_AUTH');
  const allowsExternal2FA = derivedRecipientAccessAuth.includes('EXTERNAL_TWO_FACTOR_AUTH');
  const hasAuthenticatorEnabled = user?.twoFactorEnabled === true;

  // Email always comes with TWO_FACTOR_AUTH, so a choice exists only when a second method does.
  const hasMethodChoice = allowsTwoFactorAuth && (hasAuthenticatorEnabled || allowsExternal2FA);
  const onlyMethod: TwoFactorMethod = allowsTwoFactorAuth ? 'email' : 'external';

  const [step, setStep] = useState<FormStep>(hasMethodChoice ? 'method-selection' : 'code-input');
  const [selectedMethod, setSelectedMethod] = useState<TwoFactorMethod | null>(hasMethodChoice ? null : onlyMethod);

  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [millisecondsRemaining, setMillisecondsRemaining] = useState<number | null>(null);
  const [externalCodeError, setExternalCodeError] = useState<ExternalCodeError | null>(null);

  const { _ } = useLingui();
  const { toast } = useToast();

  const { mutateAsync: request2FAEmail, isPending: isRequesting2FAEmail } =
    trpc.document.accessAuth.request2FAEmail.useMutation();

  const { mutateAsync: requestExternal2FACode, isPending: isRequestingExternal2FACode } =
    trpc.document.accessAuth.requestExternal2FACode.useMutation();

  const isRequestingCode = isRequesting2FAEmail || isRequestingExternal2FACode;

  const form = useForm({
    resolver: zodResolver(ZAccessAuth2FAFormSchema),
    defaultValues: {
      token: '',
    },
  });

  const onMethodSelect = async (method: TwoFactorMethod) => {
    setSelectedMethod(method);

    if (method === 'email') {
      try {
        const result = await request2FAEmail({
          token: token,
        });

        setExpiresAt(result.expiresAt);
        setMillisecondsRemaining(result.expiresAt.valueOf() - Date.now());

        setStep('code-input');
      } catch (error) {
        toast({
          title: _(msg`An error occurred`),
          description: _(
            msg`We encountered an unknown error while attempting to request the two-factor authentication code. Please try again later.`,
          ),
          variant: 'destructive',
        });

        return;
      }
    }

    // A failed send still shows the code input, where the recipient can ask for the code again.
    if (method === 'external') {
      void requestExternalCode();
    }

    setStep('code-input');
  };

  const onFormSubmit = (data: TAccessAuth2FAFormSchema) => {
    if (!selectedMethod) {
      return;
    }

    // Prepare the auth options for the completion attempt
    const accessAuthOptions: TRecipientAccessAuth =
      selectedMethod === 'external'
        ? { type: 'EXTERNAL_TWO_FACTOR_AUTH', token: data.token }
        : { type: 'TWO_FACTOR_AUTH', token: data.token, method: selectedMethod };

    onSubmit(accessAuthOptions);
  };

  const onGoBack = () => {
    setStep('method-selection');
    setSelectedMethod(null);
    setExpiresAt(null);
    setMillisecondsRemaining(null);
    setExternalCodeError(null);
  };

  const requestEmailCode = async () => {
    if (selectedMethod !== 'email') {
      return;
    }

    try {
      const result = await request2FAEmail({
        token: token,
      });

      setExpiresAt(result.expiresAt);
      setMillisecondsRemaining(result.expiresAt.valueOf() - Date.now());
    } catch (error) {
      toast({
        title: _(msg`An error occurred`),
        description: _(
          msg`We encountered an unknown error while attempting to request the two-factor authentication code. Please try again later.`,
        ),
        variant: 'destructive',
      });
    }
  };

  const requestExternalCode = async () => {
    setExternalCodeError(null);

    try {
      const result = await requestExternal2FACode({
        token,
      });

      setExpiresAt(result.expiresAt);
      setMillisecondsRemaining(result.expiresAt.valueOf() - Date.now());
    } catch (err) {
      const error = AppError.parseError(err);

      setExternalCodeError(error.code === AppErrorCode.TOO_MANY_REQUESTS ? 'too-many-requests' : 'not-sent');
    }
  };

  useEffect(() => {
    const interval = setInterval(() => {
      if (expiresAt) {
        setMillisecondsRemaining(expiresAt.valueOf() - Date.now());
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [expiresAt]);

  // Deferred so StrictMode's dev-only effect re-run cancels the first call. Calling it
  // directly sends two codes, and a ref guard leaves isPending stuck on true.
  useEffect(() => {
    if (hasMethodChoice) {
      return;
    }

    // A refused code mounts this form again with an error. The last code from the sender is still
    // valid and every send costs them a message, so wait for the recipient to ask for another one.
    if (onlyMethod === 'external' && error) {
      return;
    }

    const timeout = setTimeout(() => void (onlyMethod === 'email' ? requestEmailCode() : requestExternalCode()), 0);

    return () => clearTimeout(timeout);
  }, []);

  return (
    <div className="space-y-4 py-4">
      {error && (
        <Alert variant="destructive" padding="tight" className="text-sm">
          {error}
        </Alert>
      )}

      {step === 'method-selection' && (
        <div className="space-y-4">
          <div>
            <h3 className="font-semibold text-lg">
              <Trans>Choose verification method</Trans>
            </h3>
            <p className="text-muted-foreground text-sm">
              <Trans>Please select how you'd like to receive your verification code.</Trans>
            </p>
          </div>

          <div className="space-y-3">
            <Button
              type="button"
              variant="outline"
              className="flex h-auto w-full justify-start gap-3 p-4"
              onClick={async () => onMethodSelect('email')}
              disabled={isRequestingCode}
            >
              <MailIcon className="h-5 w-5" />
              <div className="text-left">
                <div className="font-medium">
                  <Trans>Email verification</Trans>
                </div>
                <div className="text-muted-foreground text-sm">
                  <Trans>We'll send a 6-digit code to your email</Trans>
                </div>
              </div>
            </Button>

            {hasAuthenticatorEnabled && (
              <Button
                type="button"
                variant="outline"
                className="flex h-auto w-full justify-start gap-3 p-4"
                onClick={async () => onMethodSelect('authenticator')}
                disabled={isRequestingCode}
              >
                <KeyIcon className="h-5 w-5" />
                <div className="text-left">
                  <div className="font-medium">
                    <Trans>Authenticator app</Trans>
                  </div>
                  <div className="text-muted-foreground text-sm">
                    <Trans>Use your authenticator app to generate a code</Trans>
                  </div>
                </div>
              </Button>
            )}

            {allowsExternal2FA && (
              <Button
                type="button"
                variant="outline"
                className="flex h-auto w-full justify-start gap-3 p-4"
                onClick={async () => onMethodSelect('external')}
                disabled={isRequestingCode}
              >
                <SmartphoneIcon className="h-5 w-5" />
                <div className="text-left">
                  <div className="font-medium">
                    <Trans>Code from the sender</Trans>
                  </div>
                  <div className="text-muted-foreground text-sm">
                    <Trans>The sender of this document will send you a 6-digit code</Trans>
                  </div>
                </div>
              </Button>
            )}
          </div>
        </div>
      )}

      {step === 'code-input' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {hasMethodChoice && (
              <Button type="button" variant="ghost" size="sm" onClick={onGoBack}>
                <ArrowLeftIcon className="h-4 w-4" />
              </Button>
            )}

            <h3 className="font-semibold text-lg">
              <Trans>Enter verification code</Trans>
            </h3>
          </div>

          <div className="text-muted-foreground text-sm">
            {match(selectedMethod)
              .with('email', () => (
                <Trans>
                  We've sent a 6-digit verification code to your email. Please enter it below to complete the document.
                </Trans>
              ))
              .with('external', () => (
                <Trans>
                  The sender of this document has sent you a 6-digit verification code. Please enter it below to
                  complete the document.
                </Trans>
              ))
              .otherwise(() => (
                <Trans>Please open your authenticator app and enter the 6-digit code for this document.</Trans>
              ))}
          </div>

          {externalCodeError && (
            <Alert variant="destructive" padding="tight" className="text-sm">
              {match(externalCodeError)
                .with('not-sent', () => (
                  <Trans>We could not send your code. Try again, or contact the sender of this document.</Trans>
                ))
                .with('too-many-requests', () => (
                  <Trans>
                    You have requested too many codes. Enter the most recent code, or wait 15 minutes and try again.
                  </Trans>
                ))
                .exhaustive()}
            </Alert>
          )}

          <Form {...form}>
            <form id="access-auth-2fa-form" className="space-y-4" onSubmit={form.handleSubmit(onFormSubmit)}>
              <fieldset disabled={isRequestingCode || form.formState.isSubmitting}>
                <FormField
                  control={form.control}
                  name="token"
                  render={({ field }) => (
                    <FormItem className="flex-1 items-center justify-center">
                      <PinInput
                        {...field}
                        maxLength={6}
                        autoFocus
                        inputMode="numeric"
                        pattern="^\d+$"
                        aria-label="2FA code"
                        containerClassName="h-12 justify-center"
                      >
                        <PinInputGroup>
                          <PinInputSlot className="h-12 w-12 text-lg" index={0} />
                          <PinInputSlot className="h-12 w-12 text-lg" index={1} />
                          <PinInputSlot className="h-12 w-12 text-lg" index={2} />
                          <PinInputSlot className="h-12 w-12 text-lg" index={3} />
                          <PinInputSlot className="h-12 w-12 text-lg" index={4} />
                          <PinInputSlot className="h-12 w-12 text-lg" index={5} />
                        </PinInputGroup>
                      </PinInput>

                      {expiresAt && millisecondsRemaining !== null && (
                        <div
                          className={cn('mt-2 text-center text-muted-foreground text-sm', {
                            'text-destructive': millisecondsRemaining <= 0,
                          })}
                        >
                          <Trans>
                            Expires in {DateTime.fromMillis(Math.max(millisecondsRemaining, 0)).toFormat('mm:ss')}
                          </Trans>
                        </div>
                      )}
                    </FormItem>
                  )}
                />

                <div className="mt-4 space-y-2">
                  <Button
                    type="submit"
                    form="access-auth-2fa-form"
                    className="w-full"
                    disabled={!form.formState.isValid}
                    loading={isRequestingCode || form.formState.isSubmitting}
                  >
                    <Trans>Verify & Complete</Trans>
                  </Button>

                  {(selectedMethod === 'email' || selectedMethod === 'external') && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="w-full"
                      onClick={selectedMethod === 'email' ? requestEmailCode : requestExternalCode}
                      loading={isRequestingCode}
                    >
                      <Trans>Resend code</Trans>
                    </Button>
                  )}
                </div>
              </fieldset>
            </form>
          </Form>
        </div>
      )}
    </div>
  );
};
