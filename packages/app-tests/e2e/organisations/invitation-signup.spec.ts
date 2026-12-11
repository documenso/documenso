import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '@documenso/lib/constants/email';
import { prisma } from '@documenso/prisma';
import { seedOrganisationMemberInvite } from '@documenso/prisma/seed/organisations';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';

import { apiSignin, WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { waitForConfirmationEmail } from '../fixtures/email';
import { waitForHydration } from '../fixtures/hydration';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Organisation invitation onboarding', () => {
  test('verifies a new account in another browser before accepting the invitation', async ({ page, browser }) => {
    const { invitation, organisation } = await seedInvitation();
    const returnTo = `/organisation/invite/${invitation.token}`;

    await page.goto(returnTo);
    await page.getByRole('link', { name: 'Create account', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/signup' && url.searchParams.get('returnTo') === returnTo);
    await expect(page.getByLabel('Email Address', { exact: true })).toHaveValue(invitation.email);

    // Switching auth forms must not lose the pending invitation.
    await page.getByRole('link', { name: 'Sign in instead' }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && url.searchParams.get('returnTo') === returnTo);
    await page.getByRole('link', { name: 'Sign up', exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === '/signup' && url.searchParams.get('returnTo') === returnTo);
    await waitForHydration(page, 'input[name="name"]');

    await page.getByLabel('Full Name', { exact: true }).fill('Invited User');
    await page.getByLabel('Email Address', { exact: true }).fill(invitation.email);
    await page.getByLabel('Password', { exact: true }).fill('Password123#');
    await page.getByTestId('signature-pad-dialog-button').click();
    await page.getByRole('tab', { name: 'Type', exact: true }).click();
    await page.getByTestId('signature-pad-type-input').fill('Invited User');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await page.getByRole('button', { name: 'Create account', exact: true }).click();

    await expect(page).toHaveURL(
      (url) => url.pathname === '/unverified-account' && url.searchParams.get('returnTo') === returnTo,
    );

    const confirmation = await waitForConfirmationEmail({ request: page.request, email: invitation.email });
    expect(confirmation.url.searchParams.get('returnTo')).toBe(returnTo);

    const verificationContext = await browser.newContext({ baseURL: NEXT_PUBLIC_WEBAPP_URL() });

    try {
      const verificationPage = await verificationContext.newPage();
      await verificationPage.goto(confirmation.url.toString());
      await expect(verificationPage.getByRole('heading', { name: 'Email Confirmed!', exact: true })).toBeVisible();
      await verificationPage.getByRole('link', { name: 'Continue', exact: true }).click();
      await expect(verificationPage).toHaveURL(returnTo);

      await waitForHydration(verificationPage, 'button');
      await verificationPage.getByRole('button', { name: 'Accept', exact: true }).click();
      await expect(verificationPage.getByRole('heading', { name: 'Invitation accepted!' })).toBeVisible();
      // This link is only shown when the verifying browser is signed in as the invitee.
      await expect(verificationPage.getByRole('link', { name: 'Continue', exact: true })).toHaveAttribute('href', '/');

      expect(
        await prisma.organisationMember.count({
          where: {
            organisationId: organisation.id,
            user: {
              email: invitation.email,
            },
          },
        }),
      ).toBe(1);
    } finally {
      await verificationContext.close();
    }
  });

  test('rejects acceptance over the API until the email is verified', async ({ request }) => {
    const { user } = await seedUser({ verified: false });
    const { invitation, organisation } = await seedInvitation(user.email);

    // The token endpoint must enforce verification itself, independently of the UI redirect.
    const acceptResponse = await request.post('/api/trpc/organisation.member.invite.accept', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: { json: { token: invitation.token } },
    });

    expect(acceptResponse.status()).toBe(403);
    expect(await acceptResponse.json()).toMatchObject({
      error: { json: { data: { code: 'UNVERIFIED_EMAIL', httpStatus: 403 } } },
    });
    expect(
      await prisma.organisationMember.count({
        where: {
          organisationId: organisation.id,
          userId: user.id,
        },
      }),
    ).toBe(0);
  });

  test('carries the invitation through sign in, resend and an expired link for an existing unverified user', async ({
    page,
  }) => {
    const { user } = await seedUser({ verified: false });
    const { invitation } = await seedInvitation(user.email);
    const returnTo = `/organisation/invite/${invitation.token}`;

    // A confirmation link from ten minutes ago: still valid, but it doesn't carry the invitation.
    const earlierResponse = await page.request.post('/api/auth/email-password/resend-verify-email', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: { email: user.email },
    });
    expect(earlierResponse.ok()).toBe(true);

    const earlierConfirmation = await waitForConfirmationEmail({ request: page.request, email: user.email });

    await prisma.verificationToken.updateMany({
      where: {
        userId: user.id,
        identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER,
      },
      data: {
        createdAt: new Date(Date.now() - 10 * 60 * 1000),
      },
    });

    // A signed-out invitee with an unverified account is sent to sign in, not straight to email confirmation.
    await page.goto(returnTo);
    await expect(page).toHaveURL((url) => url.pathname === '/signin' && url.searchParams.get('returnTo') === returnTo);
    await waitForHydration(page, 'input[name="email"]');
    await page.getByLabel('Email', { exact: true }).fill(user.email);
    await page.getByLabel('Password', { exact: true }).fill('password');
    await page.getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL(
      (url) => url.pathname === '/unverified-account' && url.searchParams.get('returnTo') === returnTo,
    );

    const signInConfirmation = await waitForConfirmationEmail({
      request: page.request,
      email: user.email,
      excludedMessageIds: [earlierConfirmation.id],
    });
    expect(signInConfirmation.url.searchParams.get('returnTo')).toBe(returnTo);

    await page.getByLabel('Email address', { exact: true }).fill(user.email);
    await page.getByRole('button', { name: 'Send confirmation email', exact: true }).click();
    const resentConfirmation = await waitForConfirmationEmail({
      request: page.request,
      email: user.email,
      excludedMessageIds: [earlierConfirmation.id, signInConfirmation.id],
    });
    expect(resentConfirmation.url.searchParams.get('returnTo')).toBe(returnTo);

    // Move tokens beyond both expiry and the replacement-email throttle without waiting an hour.
    await prisma.verificationToken.updateMany({
      where: {
        userId: user.id,
        identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER,
      },
      data: {
        createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
        expires: new Date(Date.now() - 60 * 60 * 1000),
      },
    });

    await page.goto(resentConfirmation.url.toString());
    await expect(page.getByRole('heading', { name: 'Your token has expired!' })).toBeVisible();

    const replacement = await waitForConfirmationEmail({
      request: page.request,
      email: user.email,
      excludedMessageIds: [earlierConfirmation.id, signInConfirmation.id, resentConfirmation.id],
    });
    expect(replacement.url.searchParams.get('returnTo')).toBe(returnTo);
  });

  test('leaves a visitor signed in to another account on the invitation', async ({ page }) => {
    const { user } = await seedUser({ verified: false });
    const { invitation } = await seedInvitation(user.email);
    const { user: otherUser } = await seedUser();
    const returnTo = `/organisation/invite/${invitation.token}`;

    await apiSignin({ page, email: otherUser.email });

    await page.goto(returnTo);
    await expect(page.getByRole('button', { name: 'Decline', exact: true })).toBeVisible();
    await expect(page).toHaveURL(returnTo);
  });

  test('returns to the invitation from a confirmation link that was already used', async ({ page }) => {
    const { user } = await seedUser({ verified: false });
    const { invitation } = await seedInvitation(user.email);
    const returnTo = `/organisation/invite/${invitation.token}`;

    const response = await page.request.post('/api/auth/email-password/resend-verify-email', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: { email: user.email, returnTo },
    });
    expect(response.ok()).toBe(true);

    const confirmation = await waitForConfirmationEmail({ request: page.request, email: user.email });

    await page.goto(confirmation.url.toString());
    await expect(page.getByRole('heading', { name: 'Email Confirmed!', exact: true })).toBeVisible();

    // Open the link again signed out, as when it was first used on another device.
    await page.context().clearCookies();
    await page.goto(confirmation.url.toString());
    await expect(page.getByRole('heading', { name: 'Email already confirmed', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Continue', exact: true }).click();
    await expect(page).toHaveURL(returnTo);
  });

  test('lets an invitee with an unverified account decline without verifying', async ({ page }) => {
    const { user } = await seedUser({ verified: false });
    const { invitation } = await seedInvitation(user.email);

    await page.goto(`/organisation/invite/${invitation.token}?action=decline`);
    await waitForHydration(page, 'button');
    await page.getByRole('button', { name: 'Decline', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Invitation declined', exact: true })).toBeVisible();
  });

  test('discards external destinations in confirmation emails and the verification page', async ({ page }) => {
    const { user, team } = await seedUser({ verified: false });
    const unsafeReturnTo = '//example.invalid/untrusted';

    const response = await page.request.post('/api/auth/email-password/resend-verify-email', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: { email: user.email, returnTo: unsafeReturnTo },
    });
    expect(response.ok()).toBe(true);

    const confirmation = await waitForConfirmationEmail({ request: page.request, email: user.email });
    expect(confirmation.url.searchParams.has('returnTo')).toBe(false);

    // Tampering with the emailed link must not turn successful verification into an open redirect.
    await page.goto(`${confirmation.url}?returnTo=${encodeURIComponent(unsafeReturnTo)}`);
    await expect(page.getByRole('heading', { name: 'Email Confirmed!', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Continue', exact: true }).click();
    await expect(page).toHaveURL(`/t/${team.url}/documents`);
  });

  test('keeps API destinations out of confirmation emails', async ({ page }) => {
    const { user } = await seedUser({ verified: false });

    // The embed sign-in popup hands its API completion URL to the sign-in form as `returnTo`.
    const response = await page.request.post('/api/auth/email-password/resend-verify-email', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: { email: user.email, returnTo: '/api/auth/embed/complete?state=abc' },
    });
    expect(response.ok()).toBe(true);

    const confirmation = await waitForConfirmationEmail({ request: page.request, email: user.email });
    expect(confirmation.url.searchParams.has('returnTo')).toBe(false);
  });
});

const seedInvitation = async (email?: string) => {
  const { organisation } = await seedUser();
  const invitation = await seedOrganisationMemberInvite({ organisationId: organisation.id, email });

  return { invitation, organisation };
};
