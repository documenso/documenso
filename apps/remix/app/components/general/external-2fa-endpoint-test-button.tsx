import { trpc } from '@documenso/trpc/react';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';

/**
 * Sends a sample request to the external 2FA endpoint of the team and reports the answer in a toast.
 */
export const useExternal2FAEndpointTest = () => {
  const { t } = useLingui();
  const { toast } = useToast();

  const { mutateAsync: testEndpoint, isPending } = trpc.webhook.external2FAEndpoint.test.useMutation();

  const sendTest = async () => {
    try {
      const { success, responseCode } = await testEndpoint();

      if (success) {
        toast({
          title: t`Test request accepted`,
          description: t`Your endpoint responded with ${responseCode}.`,
        });

        return;
      }

      toast({
        title: t`Test request failed`,
        description:
          responseCode === 0
            ? t`No response within 5 seconds, or the connection failed.`
            : t`Your endpoint responded with ${responseCode}. Expected a 2xx status.`,
        variant: 'destructive',
      });
    } catch {
      toast({
        title: t`Test request failed`,
        description: t`We could not send the test request. Please try again later.`,
        variant: 'destructive',
      });
    }
  };

  return {
    sendTest,
    isPending,
  };
};

export const External2FAEndpointTestButton = () => {
  const { sendTest, isPending } = useExternal2FAEndpointTest();

  return (
    <Button type="button" variant="outline" loading={isPending} onClick={sendTest}>
      <Trans>Send test</Trans>
    </Button>
  );
};
