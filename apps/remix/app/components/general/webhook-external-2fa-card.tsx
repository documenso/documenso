import { trpc } from '@documenso/trpc/react';
import { Badge } from '@documenso/ui/primitives/badge';
import { Button } from '@documenso/ui/primitives/button';
import { Skeleton } from '@documenso/ui/primitives/skeleton';
import {
  SplitButton,
  SplitButtonAction,
  SplitButtonDropdown,
  SplitButtonDropdownItem,
} from '@documenso/ui/primitives/split-button';
import { Trans, useLingui } from '@lingui/react/macro';
import { ScrollTextIcon, SendIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCurrentTeam } from '~/providers/team';
import { External2FAEndpointCreateDialog } from '../dialogs/external-2fa-endpoint-create-dialog';
import { External2FAEndpointDeleteDialog } from '../dialogs/external-2fa-endpoint-delete-dialog';
import { External2FAEndpointEditDialog } from '../dialogs/external-2fa-endpoint-edit-dialog';

import { useExternal2FAEndpointTest } from './external-2fa-endpoint-test-button';

export const WebhookExternal2FACard = () => {
  const { t } = useLingui();

  const team = useCurrentTeam();

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const { data: endpoint, isLoading } = trpc.webhook.external2FAEndpoint.get.useQuery();

  const { sendTest, isPending: isSendingTest } = useExternal2FAEndpointTest();

  if (isLoading) {
    return <Skeleton className="h-20 w-full rounded-lg" />;
  }

  return (
    <section
      aria-label={t`External 2FA codes`}
      className="flex flex-col gap-4 rounded-lg border border-border p-4 md:flex-row md:items-center md:justify-between"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold text-foreground text-sm">
            <Trans>External 2FA codes</Trans>
          </h3>

          <Badge variant={endpoint ? 'default' : 'neutral'} size="small">
            {endpoint ? <Trans>Active</Trans> : <Trans>Not set up</Trans>}
          </Badge>
        </div>

        {endpoint ? (
          <p className="mt-1 truncate text-muted-foreground text-sm" title={endpoint.webhookUrl}>
            {endpoint.webhookUrl}
          </p>
        ) : (
          <p className="mt-1 text-muted-foreground text-sm">
            <Trans>Send 2FA codes to your recipients through your own channel, such as SMS.</Trans>
          </p>
        )}
      </div>

      {endpoint ? (
        <SplitButton variant="outline" size="sm" className="flex-shrink-0 self-start md:self-center">
          <External2FAEndpointEditDialog
            webhookUrl={endpoint.webhookUrl}
            trigger={
              <SplitButtonAction>
                <Trans>Edit</Trans>
              </SplitButtonAction>
            }
          />

          <SplitButtonDropdown loading={isSendingTest}>
            <SplitButtonDropdownItem asChild>
              <Link to={`/t/${team.url}/settings/webhooks/${endpoint.id}`}>
                <ScrollTextIcon className="mr-2 h-4 w-4" />
                <Trans>Logs</Trans>
              </Link>
            </SplitButtonDropdownItem>

            <SplitButtonDropdownItem onSelect={() => void sendTest()}>
              <SendIcon className="mr-2 h-4 w-4" />
              <Trans>Send test</Trans>
            </SplitButtonDropdownItem>

            <External2FAEndpointDeleteDialog
              trigger={
                <SplitButtonDropdownItem asChild onSelect={(e) => e.preventDefault()}>
                  <div>
                    <Trash2Icon className="mr-2 h-4 w-4" />
                    <Trans>Delete</Trans>
                  </div>
                </SplitButtonDropdownItem>
              }
            />
          </SplitButtonDropdown>
        </SplitButton>
      ) : (
        <Button variant="outline" size="sm" className="flex-shrink-0" onClick={() => setIsCreateDialogOpen(true)}>
          <Trans>Set up</Trans>
        </Button>
      )}

      {/* Rendered outside the branches above: creating the endpoint switches the branch while this still shows the secret. */}
      <External2FAEndpointCreateDialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen} />
    </section>
  );
};
