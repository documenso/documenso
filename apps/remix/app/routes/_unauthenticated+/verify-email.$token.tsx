import { authClient } from '@documenso/auth/client';
import { useOptionalSession } from '@documenso/lib/client-only/providers/session';
import { EMAIL_VERIFICATION_STATE } from '@documenso/lib/constants/email';
import { isValidReturnTo, normalizeReturnTo } from '@documenso/lib/utils/is-valid-return-to';
import { Button } from '@documenso/ui/primitives/button';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react';
import { Trans } from '@lingui/react/macro';
import { AlertTriangle, CheckCircle2, Loader, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, redirect, useNavigate } from 'react-router';
import { match } from 'ts-pattern';

import type { Route } from './+types/verify-email.$token';

export const loader = ({ params, request }: Route.LoaderArgs) => {
  const { token } = params;

  if (!token) {
    throw redirect('/verify-email');
  }

  let returnTo = new URL(request.url).searchParams.get('returnTo') ?? undefined;

  returnTo = isValidReturnTo(returnTo) ? normalizeReturnTo(returnTo) : undefined;

  return {
    token,
    returnTo,
  };
};

export default function VerifyEmailPage({ loaderData }: Route.ComponentProps) {
  const { token, returnTo } = loaderData;

  const { refreshSession } = useOptionalSession();
  const { _ } = useLingui();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [state, setState] = useState<keyof typeof EMAIL_VERIFICATION_STATE | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const verifyToken = async () => {
    setIsLoading(true);

    try {
      const response = await authClient.emailPassword.verifyEmail({
        token,
        returnTo,
      });

      await refreshSession();

      setState(response.state);
    } catch (err) {
      console.error(err);

      toast({
        title: _(msg`Something went wrong`),
        description: _(msg`We were unable to verify your email at this time.`),
      });

      await navigate('/verify-email');
    }

    setIsLoading(false);
  };

  useEffect(() => {
    void verifyToken();
  }, []);

  if (isLoading || state === null) {
    return (
      <div className="relative">
        <Loader className="h-8 w-8 animate-spin text-documenso" />
      </div>
    );
  }

  return match(state)
    .with(EMAIL_VERIFICATION_STATE.NOT_FOUND, () => (
      <div className="w-screen max-w-lg px-4">
        <div className="flex w-full items-start">
          <div className="mt-1 mr-4 hidden md:block">
            <AlertTriangle className="h-10 w-10 text-yellow-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="font-bold text-2xl md:text-4xl">
              <Trans>Something went wrong</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>
                We were unable to verify your email. If your email is not verified already, please try again.
              </Trans>
            </p>

            <Button className="mt-4" asChild>
              <Link to="/">
                <Trans>Go back home</Trans>
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.EXPIRED, () => (
      <div className="w-screen max-w-lg px-4">
        <div className="flex w-full items-start">
          <div className="mt-1 mr-4 hidden md:block">
            <XCircle className="h-10 w-10 text-destructive" strokeWidth={2} />
          </div>

          <div>
            <h2 className="font-bold text-2xl md:text-4xl">
              <Trans>Your token has expired!</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>
                It seems that the provided token has expired. We've just sent you another token, please check your email
                and try again.
              </Trans>
            </p>

            <Button className="mt-4" asChild>
              <Link to="/">
                <Trans>Go back home</Trans>
              </Link>
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.VERIFIED, () => (
      <div className="w-screen max-w-lg px-4">
        <div className="flex w-full items-start">
          <div className="mt-1 mr-4 hidden md:block">
            <CheckCircle2 className="h-10 w-10 text-green-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="font-bold text-2xl md:text-4xl">
              <Trans>Email Confirmed!</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>Your email has been successfully confirmed! You can now use all features of Documenso.</Trans>
            </p>

            {/* `normalizeReturnTo` keeps the sub-path, so a router `<Link>` would prefix it twice. */}
            <Button className="mt-4" asChild>
              {returnTo ? (
                <a href={returnTo}>
                  <Trans>Continue</Trans>
                </a>
              ) : (
                <Link to="/">
                  <Trans>Continue</Trans>
                </Link>
              )}
            </Button>
          </div>
        </div>
      </div>
    ))
    .with(EMAIL_VERIFICATION_STATE.ALREADY_VERIFIED, () => (
      <div className="w-screen max-w-lg px-4">
        <div className="flex w-full items-start">
          <div className="mt-1 mr-4 hidden md:block">
            <CheckCircle2 className="h-10 w-10 text-green-500" strokeWidth={2} />
          </div>

          <div>
            <h2 className="font-bold text-2xl md:text-4xl">
              <Trans>Email already confirmed</Trans>
            </h2>

            <p className="mt-4 text-muted-foreground">
              <Trans>Your email has already been confirmed. You can now use all features of Documenso.</Trans>
            </p>

            {/*
             * Verifying signs the user in, but an already verified token does
             * not, so the destination has to go through sign in first.
             */}
            {returnTo ? (
              <Button className="mt-4" asChild>
                <Link to={`/signin?returnTo=${encodeURIComponent(returnTo)}`}>
                  <Trans>Continue</Trans>
                </Link>
              </Button>
            ) : (
              <Button className="mt-4" asChild>
                <Link to="/">
                  <Trans>Go back home</Trans>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    ))
    .exhaustive();
}
