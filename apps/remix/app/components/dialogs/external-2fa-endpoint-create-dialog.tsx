import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { ZCreateExternal2FAEndpointRequestSchema } from '@documenso/trpc/server/webhook-router/create-external-2fa-endpoint.types';
import { CopyTextButton } from '@documenso/ui/components/common/copy-text-button';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

import { External2FAEndpointTestButton } from '../general/external-2fa-endpoint-test-button';

type TCreateExternal2FAEndpointFormSchema = z.infer<typeof ZCreateExternal2FAEndpointRequestSchema>;

export type External2FAEndpointCreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export const External2FAEndpointCreateDialog = ({ open, onOpenChange }: External2FAEndpointCreateDialogProps) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const form = useForm<TCreateExternal2FAEndpointFormSchema>({
    resolver: zodResolver(ZCreateExternal2FAEndpointRequestSchema),
    defaultValues: {
      webhookUrl: '',
    },
  });

  const { mutateAsync: createEndpoint } = trpc.webhook.external2FAEndpoint.create.useMutation();

  const onSubmit = async ({ webhookUrl }: TCreateExternal2FAEndpointFormSchema) => {
    try {
      const { secret } = await createEndpoint({ webhookUrl });

      setCreatedSecret(secret);
    } catch (err) {
      const error = AppError.parseError(err);

      if (error.code === AppErrorCode.WEBHOOK_HTTPS_REQUIRED) {
        form.setError('webhookUrl', { message: t`The URL must use HTTPS.` });

        return;
      }

      toast({
        title: t`An error occurred`,
        description: t`We could not set up the endpoint. Please try again later.`,
        variant: 'destructive',
      });
    }
  };

  useEffect(() => {
    if (open) {
      form.reset();
      setCreatedSecret(null);
    }
  }, [open, form]);

  return (
    <Dialog open={open} onOpenChange={(value) => !form.formState.isSubmitting && onOpenChange(value)}>
      <DialogContent
        className="max-w-lg"
        position="center"
        onInteractOutside={(event) => {
          // The secret is shown once, so a stray click outside must not close the dialog.
          if (createdSecret) {
            event.preventDefault();
          }
        }}
      >
        {createdSecret ? (
          <>
            <DialogHeader>
              <DialogTitle>
                <Trans>Signing secret</Trans>
              </DialogTitle>

              <DialogDescription>
                <Trans>Copy it now to verify requests. You won't be able to see it again.</Trans>
              </DialogDescription>
            </DialogHeader>

            <div className="relative">
              <Input
                className="pr-12 font-mono text-sm"
                aria-label={t`Signing secret`}
                name="createdSecret"
                readOnly
                value={createdSecret}
              />

              <div className="absolute top-0 right-2 bottom-0 flex items-center justify-center">
                <CopyTextButton
                  value={createdSecret}
                  onCopySuccess={() => toast({ title: t`Secret copied to clipboard` })}
                />
              </div>
            </div>

            <DialogFooter>
              <External2FAEndpointTestButton />

              <Button type="button" onClick={() => onOpenChange(false)}>
                <Trans>Done</Trans>
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                <Trans>Set up external 2FA codes</Trans>
              </DialogTitle>

              <DialogDescription>
                <Trans>We'll send each code to this URL so you can pass it on to the recipient.</Trans>
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)}>
                <fieldset className="flex h-full flex-col space-y-4" disabled={form.formState.isSubmitting}>
                  <FormField
                    control={form.control}
                    name="webhookUrl"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel required>
                          <Trans>Endpoint URL</Trans>
                        </FormLabel>

                        <FormControl>
                          <Input className="bg-background" placeholder="https://" {...field} />
                        </FormControl>

                        <FormDescription>
                          <Trans>Must use HTTPS and respond within 5 seconds.</Trans>
                        </FormDescription>

                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <DialogFooter>
                    <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
                      <Trans>Cancel</Trans>
                    </Button>

                    <Button type="submit" loading={form.formState.isSubmitting}>
                      <Trans>Continue</Trans>
                    </Button>
                  </DialogFooter>
                </fieldset>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
