import { downloadFile } from '@documenso/lib/client-only/download-file';
import { unsafeGetEntireEnvelope } from '@documenso/lib/server-only/admin/get-entire-document';
import { base64 } from '@documenso/lib/universal/base64';
import { isDocumentCompleted } from '@documenso/lib/utils/document';
import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';
import { trpc } from '@documenso/trpc/react';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@documenso/ui/primitives/accordion';
import { Badge } from '@documenso/ui/primitives/badge';
import { Button } from '@documenso/ui/primitives/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { EnvelopeType, RecipientRole, SigningStatus } from '@prisma/client';
import { DownloadIcon } from 'lucide-react';
import { DateTime } from 'luxon';
import { Link, redirect } from 'react-router';

import { AdminDocumentDeleteDialog } from '~/components/dialogs/admin-document-delete-dialog';
import { DocumentStatus } from '~/components/general/document/document-status';
import { SettingsHeader } from '~/components/general/settings-header';
import { AdminDocumentJobsTable } from '~/components/tables/admin-document-jobs-table';
import { AdminDocumentLogsTable } from '~/components/tables/admin-document-logs-table';
import { AdminDocumentRecipientsTable } from '~/components/tables/admin-document-recipients-table';

import type { Route } from './+types/documents.$id';

export async function loader({ params }: Route.LoaderArgs) {
  const id = params.id;

  if (!id || !id.startsWith('envelope_')) {
    throw redirect('/admin/documents');
  }

  const envelope = await unsafeGetEntireEnvelope({
    id: {
      type: 'envelopeId',
      id,
    },
    type: EnvelopeType.DOCUMENT,
  });

  return { envelope };
}

export default function AdminDocumentDetailsPage({ loaderData }: Route.ComponentProps) {
  const { envelope } = loaderData;

  const { _, i18n } = useLingui();
  const { toast } = useToast();

  const { mutate: resealDocument, isPending: isResealDocumentLoading } = trpc.admin.document.reseal.useMutation({
    onSuccess: () => {
      toast({
        title: _(msg`Sealing job started`),
        description: _(msg`See the background jobs tab for the status`),
      });
    },
    onError: () => {
      toast({
        title: _(msg`Error`),
        description: _(msg`Failed to reseal document`),
        variant: 'destructive',
      });
    },
  });

  const { mutateAsync: downloadAuditLogs, isPending: isDownloadAuditLogsLoading } =
    trpc.admin.document.downloadAuditLogs.useMutation();

  const onDownloadAuditLogsClick = async () => {
    try {
      const { data, envelopeTitle } = await downloadAuditLogs({
        envelopeId: envelope.id,
      });

      const buffer = new Uint8Array(base64.decode(data));
      const blob = new Blob([buffer], { type: 'application/pdf' });

      downloadFile({
        data: blob,
        filename: `${envelopeTitle} - Audit Logs.pdf`,
      });
    } catch {
      toast({
        title: _(msg`Something went wrong`),
        description: _(msg`Failed to download audit logs. Please try again later.`),
        variant: 'destructive',
      });
    }
  };

  return (
    <div>
      <SettingsHeader
        hideDivider
        title={envelope.title}
        badge={
          <>
            <DocumentStatus status={envelope.status} className="text-sm" />

            {envelope.deletedAt && (
              <Badge variant="destructive">
                <Trans>Deleted</Trans>
              </Badge>
            )}
          </>
        }
        subtitle={
          <>
            <Trans>Document ID</Trans>: {mapSecondaryIdToDocumentId(envelope.secondaryId)}
          </>
        }
      />

      <div className="text-muted-foreground text-sm">
        <div>
          <Trans>Created on</Trans>: {i18n.date(envelope.createdAt, DateTime.DATETIME_MED)}
        </div>

        <div>
          <Trans>Last updated at</Trans>: {i18n.date(envelope.updatedAt, DateTime.DATETIME_MED)}
        </div>
      </div>

      <hr className="my-4" />

      <h2 className="font-semibold text-lg">
        <Trans>Admin Actions</Trans>
      </h2>

      <div className="mt-2 flex gap-x-4">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                loading={isResealDocumentLoading}
                disabled={envelope.recipients.some(
                  (recipient) =>
                    recipient.signingStatus !== SigningStatus.SIGNED &&
                    recipient.signingStatus !== SigningStatus.REJECTED &&
                    recipient.role !== RecipientRole.CC,
                )}
                onClick={() => resealDocument({ id: envelope.id })}
              >
                <Trans>Reseal document</Trans>
              </Button>
            </TooltipTrigger>

            <TooltipContent className="max-w-[40ch]">
              <Trans>
                Attempts sealing the document again, useful for after a code change has occurred to resolve an erroneous
                document.
              </Trans>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <Button variant="outline" asChild>
          <Link to={`/admin/users/${envelope.userId}`}>
            <Trans>Go to owner</Trans>
          </Link>
        </Button>
      </div>

      <hr className="my-4" />
      <h2 className="font-semibold text-lg">
        <Trans>Recipients</Trans>
      </h2>

      <div className="mt-4">
        <AdminDocumentRecipientsTable
          envelopeId={envelope.id}
          isDocumentCompleted={isDocumentCompleted(envelope.status)}
          recipients={envelope.recipients}
        />
      </div>

      <hr className="my-4" />

      <div className="mt-4">
        <AdminDocumentJobsTable envelopeId={envelope.id} />
      </div>

      <hr className="my-4" />

      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-lg">
          <Trans>Audit Logs</Trans>
        </h2>

        <Button variant="outline" loading={isDownloadAuditLogsLoading} onClick={() => void onDownloadAuditLogsClick()}>
          {!isDownloadAuditLogsLoading && <DownloadIcon className="mr-1.5 h-4 w-4" />}
          <Trans>Download Audit Logs</Trans>
        </Button>
      </div>

      <Accordion type="single" collapsible className="mt-4 w-full">
        <AccordionItem value="audit-logs" className="rounded-lg border">
          <AccordionTrigger className="px-4">
            <h2 className="font-semibold text-lg">
              <Trans>View Audit Logs</Trans>
            </h2>
          </AccordionTrigger>

          <AccordionContent className="border-t px-4 pt-4">
            <AdminDocumentLogsTable envelopeId={envelope.id} />
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <hr className="my-4" />

      {envelope && <AdminDocumentDeleteDialog envelopeId={envelope.id} />}
    </div>
  );
}
