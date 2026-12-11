import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { trpc } from '@documenso/trpc/react';
import { ZCreateExternal2FAEndpointRequestSchema } from '@documenso/trpc/server/webhook-router/create-external-2fa-endpoint.types';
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
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

const ZEditExternal2FAEndpointFormSchema = ZCreateExternal2FAEndpointRequestSchema;

type TEditExternal2FAEndpointFormSchema = z.infer<typeof ZEditExternal2FAEndpointFormSchema>;

export type External2FAEndpointEditDialogProps = {
  webhookUrl: string;
  trigger: React.ReactNode;
};

export const External2FAEndpointEditDialog = ({ webhookUrl, trigger }: External2FAEndpointEditDialogProps) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);

  const form = useForm<TEditExternal2FAEndpointFormSchema>({
    resolver: zodResolver(ZEditExternal2FAEndpointFormSchema),
    values: {
      webhookUrl,
    },
  });

  const { mutateAsync: updateEndpoint } = trpc.webhook.external2FAEndpoint.update.useMutation();

  const onSubmit = async (data: TEditExternal2FAEndpointFormSchema) => {
    try {
      await updateEndpoint({ data });

      toast({
        title: t`Endpoint updated`,
      });

      setOpen(false);
    } catch (err) {
      const error = AppError.parseError(err);

      if (error.code === AppErrorCode.WEBHOOK_HTTPS_REQUIRED) {
        form.setError('webhookUrl', { message: t`The URL must use HTTPS.` });

        return;
      }

      toast({
        title: t`An error occurred`,
        description: t`We could not update the endpoint. Please try again later.`,
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !form.formState.isSubmitting && setOpen(value)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>

      <DialogContent className="max-w-lg" position="center">
        <DialogHeader>
          <DialogTitle>
            <Trans>Edit endpoint</Trans>
          </DialogTitle>

          <DialogDescription>
            <Trans>The signing secret stays the same.</Trans>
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
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  <Trans>Cancel</Trans>
                </Button>

                <Button type="submit" loading={form.formState.isSubmitting}>
                  <Trans>Update</Trans>
                </Button>
              </DialogFooter>
            </fieldset>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
};
