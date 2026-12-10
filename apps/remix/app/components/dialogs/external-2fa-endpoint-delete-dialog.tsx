import { trpc } from '@documenso/trpc/react';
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
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { useState } from 'react';

export type External2FAEndpointDeleteDialogProps = {
  trigger: React.ReactNode;
};

export const External2FAEndpointDeleteDialog = ({ trigger }: External2FAEndpointDeleteDialogProps) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [open, setOpen] = useState(false);

  const { mutateAsync: deleteEndpoint, isPending } = trpc.webhook.external2FAEndpoint.delete.useMutation();

  const onDelete = async () => {
    try {
      await deleteEndpoint();

      toast({
        title: t`Endpoint deleted`,
      });

      setOpen(false);
    } catch {
      toast({
        title: t`An error occurred`,
        description: t`We could not delete the endpoint. Please try again later.`,
        variant: 'destructive',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !isPending && setOpen(value)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Delete external 2FA endpoint</Trans>
          </DialogTitle>

          <DialogDescription>
            <Trans>
              Recipients who need an external 2FA code won't be able to sign, and you won't be able to send documents
              that require one. A new endpoint gets a new signing secret.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            <Trans>Cancel</Trans>
          </Button>

          <Button type="button" variant="destructive" loading={isPending} onClick={onDelete}>
            <Trans>Delete</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
