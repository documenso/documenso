import { toFriendlyWebhookEventName } from '@documenso/lib/universal/webhook/to-friendly-webhook-event-name';
import { trpc } from '@documenso/trpc/react';
import type { TFindWebhookCallsResponse } from '@documenso/trpc/server/webhook-router/find-webhook-calls.types';
import { CopyTextButton } from '@documenso/ui/components/common/copy-text-button';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import { Sheet, SheetContent, SheetTitle } from '@documenso/ui/primitives/sheet';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { WebhookCallStatus } from '@prisma/client';
import { RotateCwIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { createCallable } from 'react-call';

export type WebhookLogsSheetProps = {
  webhookCall: TFindWebhookCallsResponse['data'][number];
};

export const WebhookLogsSheet = createCallable<WebhookLogsSheetProps, string | null>(({ call, webhookCall }) => {
  const { t } = useLingui();
  const { toast } = useToast();

  const [activeTab, setActiveTab] = useState<'request' | 'response'>('request');

  const { mutateAsync: resendWebhookCall, isPending: isResending } = trpc.webhook.calls.resend.useMutation({
    onSuccess: () => {
      toast({ title: t`Webhook queued for resend` });
    },
    onError: () => {
      toast({ title: t`Something went wrong` });
    },
  });

  const generalWebhookDetails = useMemo(() => {
    return [
      {
        header: t`Status`,
        value: webhookCall.status === WebhookCallStatus.SUCCESS ? t`Success` : t`Failed`,
      },
      {
        header: t`Event`,
        value: webhookCall.event ? toFriendlyWebhookEventName(webhookCall.event) : webhookCall.eventType,
      },
      {
        header: t`Sent`,
        value: new Date(webhookCall.createdAt).toLocaleString(),
      },
      {
        header: t`Response Code`,
        value: webhookCall.responseCode,
      },
      {
        header: t`Destination`,
        value: webhookCall.url,
      },
    ];
  }, [webhookCall]);

  return (
    <Sheet open={true} onOpenChange={(value) => (!value ? call.end(null) : null)}>
      <SheetContent position="right" size="lg" className="max-w-2xl overflow-y-auto">
        <SheetTitle>
          <h2 className="font-semibold text-lg">
            <Trans>Webhook Details</Trans>
          </h2>
          <p className="font-mono text-muted-foreground text-xs">{webhookCall.id}</p>
        </SheetTitle>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          <div className="mt-6">
            <div className="flex items-end justify-between">
              <h4 className="mb-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">
                <Trans>Details</Trans>
              </h4>

              {/* Version 2 calls are stored with their credentials redacted, so they cannot be sent again. */}
              {webhookCall.event && (
                <Button
                  onClick={() =>
                    void resendWebhookCall({
                      webhookId: webhookCall.webhookId,
                      webhookCallId: webhookCall.id,
                    })
                  }
                  tabIndex={-1}
                  loading={isResending}
                  size="sm"
                  className="mb-2"
                >
                  {!isResending && <RotateCwIcon className="mr-2 h-3.5 w-3.5" />}
                  <Trans>Resend</Trans>
                </Button>
              )}
            </div>
            <div className="overflow-hidden rounded-lg border border-border">
              <table className="w-full text-left text-sm">
                <tbody className="divide-y divide-border bg-muted/30">
                  {generalWebhookDetails.map(({ header, value }, index) => (
                    <tr key={index}>
                      <td className="w-1/3 border-border border-r px-4 py-2 font-mono text-muted-foreground text-xs">
                        {header}
                      </td>
                      <td className="break-all px-4 py-2 font-mono text-foreground text-xs">{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payload Tabs */}
          <div className="py-6">
            <div className="mb-4 flex items-center gap-4 border-border border-b">
              <button
                onClick={() => setActiveTab('request')}
                className={cn(
                  'relative pb-2 font-medium text-sm transition-colors',
                  activeTab === 'request'
                    ? 'text-foreground after:absolute after:right-0 after:bottom-0 after:left-0 after:h-0.5 after:bg-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Trans>Request</Trans>
              </button>

              <button
                onClick={() => setActiveTab('response')}
                className={cn(
                  'relative pb-2 font-medium text-sm transition-colors',
                  activeTab === 'response'
                    ? 'text-foreground after:absolute after:right-0 after:bottom-0 after:left-0 after:h-0.5 after:bg-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Trans>Response</Trans>
              </button>
            </div>

            <div className="group relative">
              <div className="absolute top-2 right-2 opacity-0 transition-opacity group-hover:opacity-100">
                <CopyTextButton
                  value={JSON.stringify(
                    activeTab === 'request' ? webhookCall.requestBody : webhookCall.responseBody,
                    null,
                    2,
                  )}
                  onCopySuccess={() => toast({ title: t`Copied to clipboard` })}
                />
              </div>
              <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 p-4 font-mono text-foreground text-xs leading-relaxed">
                {JSON.stringify(activeTab === 'request' ? webhookCall.requestBody : webhookCall.responseBody, null, 2)}
              </pre>
            </div>

            {activeTab === 'response' && (
              <div className="mt-6">
                <h4 className="mb-3 font-semibold text-muted-foreground text-xs uppercase tracking-wider">
                  <Trans>Response Headers</Trans>
                </h4>
                <div className="overflow-hidden rounded-lg border border-border">
                  <table className="w-full text-left text-sm">
                    <tbody className="divide-y divide-border bg-muted/30">
                      {Object.entries(webhookCall.responseHeaders as Record<string, string>).map(([key, value]) => (
                        <tr key={key}>
                          <td className="w-1/3 border-border border-r px-4 py-2 font-mono text-muted-foreground text-xs">
                            {key}
                          </td>
                          <td className="break-all px-4 py-2 font-mono text-foreground text-xs">{value as string}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
});
