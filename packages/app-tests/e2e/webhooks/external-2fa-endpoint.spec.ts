import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { AppErrorCode } from '@documenso/lib/errors/app-error';
import { WEBHOOK_V2_EVENT_TYPE, WEBHOOK_VERSION } from '@documenso/lib/types/webhook-v2';
import { prisma } from '@documenso/prisma';
import { seedTeamMember } from '@documenso/prisma/seed/teams';
import { seedUser } from '@documenso/prisma/seed/users';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { TeamMemberRole, WebhookTriggerEvents } from '@prisma/client';

import { apiSignin, WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { expectTextToBeVisible } from '../fixtures/generic';
import {
  canDeliverToWebhookReceiver,
  expectValidWebhookSignature,
  seedWebhookV2,
  startWebhookReceiver,
} from '../fixtures/webhook-receiver';

const EVENT_TYPE = WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED;

/**
 * Calls a webhook route directly, as a client that ignores the page would.
 *
 * Returns the response text and the error code when the server refuses.
 */
const callWebhookRoute = async (
  page: Page,
  {
    route,
    teamId,
    input,
    method = 'POST',
  }: { route: string; teamId: number; input?: unknown; method?: 'GET' | 'POST' },
) => {
  const res = await page.context().request.fetch(`${NEXT_PUBLIC_WEBAPP_URL()}/api/trpc/webhook.${route}`, {
    method,
    headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json', 'x-team-id': String(teamId) },
    data: method === 'POST' ? JSON.stringify({ json: input ?? null }) : undefined,
  });

  const text = await res.text();

  return {
    text,
    result: res.ok() ? 'OK' : (JSON.parse(text).error.json.data.code as string),
  };
};

const findEndpoints = async (teamId: number) =>
  await prisma.webhook.findMany({ where: { teamId, version: WEBHOOK_VERSION.V2 } });

test('[EXTERNAL_2FA_ENDPOINT]: set up, edit and delete the endpoint from the webhooks page', async ({ page }) => {
  const { user, team } = await seedUser();

  await apiSignin({
    page,
    email: user.email,
    redirectPath: `/t/${team.url}/settings/webhooks`,
  });

  const card = page.getByRole('region', { name: 'External 2FA codes' });

  await expect(card.getByText('Not set up')).toBeVisible();

  await card.getByRole('button', { name: 'Set up' }).click();
  await page.getByLabel('Endpoint URL*').fill('https://example.com/2fa');
  await page.getByRole('button', { name: 'Continue' }).click();

  // The secret is generated and shown once, so the sender cannot choose a weak one.
  await expect(page.getByRole('textbox', { name: 'Signing secret' })).toHaveValue(/^whsec_[A-Za-z0-9+/]{43}=$/);

  const shownSecret = await page.getByRole('textbox', { name: 'Signing secret' }).inputValue();
  const [endpoint] = await findEndpoints(team.id);

  expect(endpoint).toMatchObject({
    webhookUrl: 'https://example.com/2fa',
    events: [EVENT_TYPE],
    eventTriggers: [],
    secret: shownSecret,
    enabled: true,
  });

  await page.getByRole('button', { name: 'Done' }).click();

  await expect(card.getByText('Active')).toBeVisible();
  await expect(card.getByText('https://example.com/2fa')).toBeVisible();

  // It is a team setting, not a row in the list of event webhooks.
  await expect(page.getByText('You have no webhooks yet.')).toBeVisible();

  await card.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Endpoint URL*').fill('https://example.com/moved');
  await page.getByRole('button', { name: 'Update' }).click();
  await expect(card.getByText('https://example.com/moved')).toBeVisible();

  expect(await findEndpoints(team.id)).toMatchObject([
    { webhookUrl: 'https://example.com/moved', secret: shownSecret },
  ]);

  await card.getByRole('button', { name: 'More options' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(card.getByText('Not set up')).toBeVisible();

  expect(await findEndpoints(team.id)).toEqual([]);
});

test('[EXTERNAL_2FA_ENDPOINT]: one HTTPS endpoint per team, with a secret that no route gives out or replaces', async ({
  page,
}) => {
  const { user, team } = await seedUser();
  const { user: otherUser, team: otherTeam } = await seedUser();

  // The endpoint of another team does not count against this team.
  await seedWebhookV2({
    webhookUrl: 'https://example.com/other-team',
    events: [EVENT_TYPE],
    userId: otherUser.id,
    teamId: otherTeam.id,
  });

  await apiSignin({ page, email: user.email });

  const create = async (webhookUrl: string) =>
    await callWebhookRoute(page, { route: 'external2FAEndpoint.create', teamId: team.id, input: { webhookUrl } });

  expect((await create('http://example.com/plain')).result).toBe(AppErrorCode.WEBHOOK_HTTPS_REQUIRED);
  expect((await create('https://example.com/first')).result).toBe('OK');
  expect((await create('https://example.com/second')).result).toBe(AppErrorCode.WEBHOOK_EVENT_ALREADY_SUBSCRIBED);

  const [endpoint, ...otherEndpoints] = await findEndpoints(team.id);

  expect(otherEndpoints).toEqual([]);
  expect(endpoint.webhookUrl).toBe('https://example.com/first');

  const update = await callWebhookRoute(page, {
    route: 'external2FAEndpoint.update',
    teamId: team.id,
    input: { data: { webhookUrl: 'http://example.com/plain' } },
  });

  expect(update.result).toBe(AppErrorCode.WEBHOOK_HTTPS_REQUIRED);

  // The routes for event webhooks must not reach the endpoint, where they could set a weak secret.
  const edit = await callWebhookRoute(page, {
    route: 'editWebhook',
    teamId: team.id,
    input: {
      id: endpoint.id,
      webhookUrl: 'https://example.com/hijacked',
      eventTriggers: [WebhookTriggerEvents.DOCUMENT_SENT],
      secret: 'chosen-by-the-client',
      enabled: true,
    },
  });

  const remove = await callWebhookRoute(page, { route: 'deleteWebhook', teamId: team.id, input: { id: endpoint.id } });

  expect(edit.result).not.toBe('OK');
  expect(remove.result).not.toBe('OK');
  expect(await findEndpoints(team.id)).toEqual([endpoint]);

  const list = await callWebhookRoute(page, { route: 'getTeamWebhooks', teamId: team.id, method: 'GET' });
  const get = await callWebhookRoute(page, { route: 'external2FAEndpoint.get', teamId: team.id, method: 'GET' });

  expect(get.text).toContain('https://example.com/first');
  expect(list.text + get.text).not.toContain(endpoint.secret);
});

test('[EXTERNAL_2FA_ENDPOINT]: team members without manage permission cannot read or change the endpoint', async ({
  page,
}) => {
  const { user, team } = await seedUser();

  const endpoint = await seedWebhookV2({
    webhookUrl: 'https://example.com/2fa',
    events: [EVENT_TYPE],
    userId: user.id,
    teamId: team.id,
  });

  const member = await seedTeamMember({ teamId: team.id, role: TeamMemberRole.MEMBER });

  await apiSignin({ page, email: member.email });

  const get = await callWebhookRoute(page, { route: 'external2FAEndpoint.get', teamId: team.id, method: 'GET' });

  expect(get.result).not.toBe('OK');
  expect(get.text).not.toContain('https://example.com/2fa');

  const mutations = [
    { route: 'external2FAEndpoint.update', input: { data: { webhookUrl: 'https://example.com/hijacked' } } },
    { route: 'external2FAEndpoint.test' },
    { route: 'external2FAEndpoint.delete' },
  ];

  for (const mutation of mutations) {
    const { result } = await callWebhookRoute(page, { ...mutation, teamId: team.id });

    expect(result, mutation.route).not.toBe('OK');
  }

  expect(await findEndpoints(team.id)).toEqual([endpoint]);
});

test('[EXTERNAL_2FA_ENDPOINT]: send test delivers a signed sample request, reports the answer and logs it without the code', async ({
  page,
}) => {
  test.skip(!canDeliverToWebhookReceiver, 'The server does not allow webhooks to 127.0.0.1');

  const { user, team } = await seedUser();

  const receiver = await startWebhookReceiver();

  try {
    const endpoint = await seedWebhookV2({
      webhookUrl: receiver.url,
      events: [EVENT_TYPE],
      userId: user.id,
      teamId: team.id,
    });

    await apiSignin({
      page,
      email: user.email,
      redirectPath: `/t/${team.url}/settings/webhooks`,
    });

    const card = page.getByRole('region', { name: 'External 2FA codes' });

    await card.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Send test' }).click();
    await expectTextToBeVisible(page, 'Your endpoint responded with 200.');

    const [request] = receiver.requests;

    expectValidWebhookSignature(request, endpoint.secret ?? '');

    // The sample must not look like a code for a real recipient.
    expect(JSON.parse(request.body)).toMatchObject({
      type: EVENT_TYPE,
      data: { envelopeId: 'envelope_test', recipientId: 0, code: '000000' },
    });

    receiver.respondWith({ status: 503, body: '{"error":"SMS provider unavailable"}' });

    await card.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Send test' }).click();
    await expectTextToBeVisible(page, 'Your endpoint responded with 503.');

    const webhookCalls = await prisma.webhookCall.findMany({
      where: { webhookId: endpoint.id },
      orderBy: { createdAt: 'asc' },
    });

    expect(
      webhookCalls.map(({ eventType, responseCode, responseBody }) => ({ eventType, responseCode, responseBody })),
    ).toEqual([
      { eventType: EVENT_TYPE, responseCode: 200, responseBody: '' },
      { eventType: EVENT_TYPE, responseCode: 503, responseBody: { error: 'SMS provider unavailable' } },
    ]);
    expect(JSON.stringify(webhookCalls)).not.toContain('000000');

    // The stored request has no code, so sending it again would deliver a broken request.
    const resend = await callWebhookRoute(page, {
      route: 'calls.resend',
      teamId: team.id,
      input: { webhookId: endpoint.id, webhookCallId: webhookCalls[0].id },
    });

    expect(resend.result).toBe(AppErrorCode.INVALID_REQUEST);

    await card.getByRole('button', { name: 'More options' }).click();
    await page.getByRole('menuitem', { name: 'Logs' }).click();
    await page.getByRole('row').filter({ hasText: '503' }).click();
    await page.getByRole('button', { name: 'Response' }).click();
    await expectTextToBeVisible(page, 'SMS provider unavailable');
    await expect(page.getByRole('button', { name: 'Resend' })).not.toBeVisible();
  } finally {
    await receiver.close();
  }
});
