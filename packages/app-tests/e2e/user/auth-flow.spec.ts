import { prisma } from '@documenso/prisma';
import { extractUserVerificationToken, seedTestEmail, seedUser } from '@documenso/prisma/seed/users';
import { expect, type Page, test } from '@playwright/test';

import { WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { signSignaturePad } from '../fixtures/signature';

test.use({ storageState: { cookies: [], origins: [] } });

test('[USER] can sign up with email and password', async ({ page }: { page: Page }) => {
  const username = 'Test User';
  const email = seedTestEmail();
  const password = 'Password123#';

  await page.goto('/signup');
  await page.getByLabel('Name').fill(username);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);

  await signSignaturePad(page);

  await page.getByRole('button', { name: 'Create account', exact: true }).click();

  await page.waitForURL('/unverified-account');

  // Wait to ensure token is created in the database
  await page.waitForTimeout(2000);

  const { token } = await extractUserVerificationToken(email);

  const team = await prisma.team.findFirstOrThrow({
    where: {
      organisation: {
        members: {
          some: {
            user: {
              email,
            },
          },
        },
      },
    },
  });

  await page.goto(`/verify-email/${token}`);

  await expect(page.getByRole('heading')).toContainText('Email Confirmed!');

  // We now automatically redirect to the home page
  await page.getByRole('link', { name: 'Continue' }).click();

  // Expect to be redirected to their only team.
  await page.waitForURL(`/t/${team.url}/documents`);
  await expect(page).toHaveURL(`/t/${team.url}/documents`);
});

test('[USER] concurrent signups with the same email return ALREADY_EXISTS', async ({ request }) => {
  const signupPayload = {
    name: 'Test User',
    email: seedTestEmail(),
    password: 'Password123#',
  };

  const responses = await Promise.all(
    Array.from({ length: 5 }, () =>
      request.post('/api/auth/email-password/signup', {
        headers: WEBAPP_ORIGIN_HEADERS,
        data: signupPayload,
      }),
    ),
  );

  const statuses = responses.map((response) => response.status()).sort();

  expect(statuses).toEqual([201, 400, 400, 400, 400]);

  const createdUsers = await prisma.user.count({
    where: {
      email: signupPayload.email,
    },
  });

  expect(createdUsers).toBe(1);

  for (const response of responses.filter((response) => response.status() === 400)) {
    expect((await response.json()).code).toBe('ALREADY_EXISTS');
  }
});

test('[USER] can sign in using email and password', async ({ page }: { page: Page }) => {
  const { user, team } = await seedUser();

  await page.goto('/signin');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('password');
  await page.getByRole('button', { name: 'Sign In' }).click();

  await page.waitForURL(`/t/${team.url}/documents`);
  await expect(page).toHaveURL(`/t/${team.url}/documents`);
});
