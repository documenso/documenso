import type { TEditorEnvelope } from '@documenso/lib/types/envelope-editor';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Trans, useLingui } from '@lingui/react/macro';

export type EnvelopeMissingSignatureFieldDialogProps = {
  /** `index` is the signer's position among all recipients, used to label signers without a name or email. */
  signers: (TEditorEnvelope['recipients'][number] & { index: number })[];
  onOpenChange: (value: boolean) => void;
  onProceed: () => void;
};

export const EnvelopeMissingSignatureFieldDialog = ({
  signers,
  onOpenChange,
  onProceed,
}: EnvelopeMissingSignatureFieldDialogProps) => {
  const { t } = useLingui();

  return (
    <Dialog open={signers.length > 0} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" position="center">
        <DialogHeader>
          <DialogTitle>
            <Trans>Missing signature fields</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              The following signers have no signature field. Documents created from this template cannot be signed by
              them until one is added.
            </Trans>
          </DialogDescription>
        </DialogHeader>

        <ul className="ml-2 list-inside list-disc text-muted-foreground text-sm">
          {signers.map((signer) => (
            <li key={signer.id}>{signer.email || signer.name || t`Recipient ${signer.index + 1}`}</li>
          ))}
        </ul>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            <Trans>Go back</Trans>
          </Button>
          <Button type="button" onClick={onProceed}>
            <Trans>Save anyway</Trans>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
