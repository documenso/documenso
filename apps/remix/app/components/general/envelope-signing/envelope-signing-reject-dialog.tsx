import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';

import { useEmbedSigningContext } from '~/components/embed/embed-signing-context';

import { DocumentSigningRejectDialog } from '../document-signing/document-signing-reject-dialog';
import { useRequiredEnvelopeSigningContext } from '../document-signing/envelope-signing-provider';

type EnvelopeSignerRejectDialogProps = {
  trigger: React.ReactNode;
};

export const EnvelopeSignerRejectDialog = ({ trigger }: EnvelopeSignerRejectDialogProps) => {
  const { envelope, recipient, isDirectTemplate } = useRequiredEnvelopeSigningContext();
  const embed = useEmbedSigningContext();

  const isDocumentRejectionAllowed =
    !isDirectTemplate && envelope.documentMeta.allowDocumentRejection && (!embed || embed.allowDocumentRejection);

  if (!isDocumentRejectionAllowed) {
    return null;
  }

  const documentId = mapSecondaryIdToDocumentId(envelope.secondaryId);

  if (!embed) {
    return <DocumentSigningRejectDialog documentId={documentId} token={recipient.token} trigger={trigger} />;
  }

  const onRejected = (reason: string) => {
    embed.onDocumentRejected({
      token: recipient.token,
      documentId,
      envelopeId: envelope.id,
      recipientId: recipient.id,
      reason,
    });
  };

  return (
    <DocumentSigningRejectDialog
      documentId={documentId}
      token={recipient.token}
      onRejected={onRejected}
      trigger={trigger}
    />
  );
};
