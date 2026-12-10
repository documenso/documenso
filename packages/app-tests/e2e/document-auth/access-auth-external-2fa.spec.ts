import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { AppErrorCode } from '@documenso/lib/errors/app-error';
import { generateTwoFactorTokenFromEmail } from '@documenso/lib/server-only/2fa/email/generate-2fa-token-from-email';
import { External2FA } from '@documenso/lib/server-only/external-2fa/external-2fa';
import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import type { TRecipientAccessAuth, TRecipientAccessAuthTypes } from '@documenso/lib/types/document-auth';
import { ZDocumentAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import { WEBHOOK_V2_EVENT_TYPE } from '@documenso/lib/types/webhook-v2';
import { createDocumentAuthOptions, createRecipientAuthOptions } from '@documenso/lib/utils/document-auth';
import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { seedBlankDocument, seedPendingDocumentWithFullFields } from '@documenso/prisma/seed/documents';
import { seedTestEmail, seedUser } from '@documenso/prisma/seed/users';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import {
  DocumentSigningOrder,
  EnvelopeType,
  FieldType,
  type Recipient,
  RecipientRole,
  SigningStatus,
} from '@prisma/client';

import { apiSignin, WEBAPP_ORIGIN_HEADERS } from '../fixtures/authentication';
import { signSignaturePad } from '../fixtures/signature';
import {
  canDeliverToWebhookReceiver,
  expectValidWebhookSignature,
  seedWebhookV2,
  startWebhookReceiver,
} from '../fixtures/webhook-receiver';

test.describe.configure({ mode: 'parallel', timeout: 60000 });

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();

const EXTERNAL: TRecipientAccessAuthTypes[] = ['EXTERNAL_TWO_FACTOR_AUTH'];

const EVENT_TYPE = WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED;

const NO_RECEIVER_REASON = 'The server does not allow webhooks to 127.0.0.1';

type WebhookReceiver = Awaited<ReturnType<typeof startWebhookReceiver>>;

const receivers: WebhookReceiver[] = [];

test.afterEach(async () => {
  await Promise.all(receivers.splice(0).map(async (receiver) => receiver.close()));
});

/**
 * Seeds a pending document with one recipient for each access auth list.
 *
 * Without fields, a recipient can complete through the API alone.
 */
const seedDocument = async (accessAuths: TRecipientAccessAuthTypes[][], fields: FieldType[] = []) => {
  const { user: owner, team } = await seedUser();

  const { document, recipients } = await seedPendingDocumentWithFullFields({
    owner,
    teamId: team.id,
    recipients: accessAuths.map(() => seedTestEmail()),
    recipientsCreateOptions: accessAuths.map((accessAuth) => ({
      authOptions: createRecipientAuthOptions({ accessAuth, actionAuth: [] }),
    })),
    fields,
  });

  return {
    owner,
    team,
    envelopeId: document.id,
    documentId: mapSecondaryIdToDocumentId(document.secondaryId),
    recipients: recipients.sort((a, b) => a.id - b.id),
  };
};

/**
 * Starts the endpoint of the sender and subscribes it to external 2FA requests of the team.
 */
const seedReceiver = async ({ userId, teamId, enabled }: { userId: number; teamId: number; enabled?: boolean }) => {
  const receiver = await startWebhookReceiver();

  receivers.push(receiver);

  const webhook = await seedWebhookV2({ webhookUrl: receiver.url, events: [EVENT_TYPE], userId, teamId, enabled });

  return { receiver, webhook };
};

const readCode = (receiver: WebhookReceiver, index: number): string =>
  JSON.parse(receiver.requests[index].body).data.code;

/**
 * An address for each recipient keeps parallel tests and repeated local runs out of one shared rate limit budget.
 */
const recipientIp = (recipientId: number) =>
  `10.${(recipientId >> 16) & 255}.${(recipientId >> 8) & 255}.${recipientId & 255}`;

const callRecipientRoute = async (
  request: APIRequestContext,
  { route, recipientId, input }: { route: string; recipientId: number; input: Record<string, unknown> },
) => {
  const res = await request.post(`${WEBAPP_BASE_URL}/api/trpc/${route}`, {
    headers: {
      ...WEBAPP_ORIGIN_HEADERS,
      'content-type': 'application/json',
      'x-forwarded-for': recipientIp(recipientId),
    },
    data: JSON.stringify({ json: input }),
  });

  const body = await res.json();

  return res.ok() ? { data: body.result.data.json } : { errorCode: body.error.json.data.code as string };
};

/**
 * Asks for a code through the route that the signing page calls.
 *
 * Returns `SENT`, or the error code when the server refuses.
 */
const requestCode = async (request: APIRequestContext, recipient: Pick<Recipient, 'id' | 'token'>) => {
  const { errorCode } = await callRecipientRoute(request, {
    route: 'document.accessAuth.requestExternal2FACode',
    recipientId: recipient.id,
    input: { token: recipient.token },
  });

  return errorCode ?? 'SENT';
};

/**
 * Completes the document through the route that the signing page calls.
 *
 * Returns the completion status, or the error code when the server refuses.
 */
const completeDocument = async (
  request: APIRequestContext,
  {
    documentId,
    recipient,
    accessAuthOptions,
  }: { documentId: number; recipient: Pick<Recipient, 'id' | 'token'>; accessAuthOptions?: TRecipientAccessAuth },
): Promise<string> => {
  const { data, errorCode } = await callRecipientRoute(request, {
    route: 'recipient.completeDocumentWithToken',
    recipientId: recipient.id,
    input: { token: recipient.token, documentId, accessAuthOptions },
  });

  return errorCode ?? data.status;
};

const find2FAAuditLogs = async (envelopeId: string) => {
  const auditLogs = await prisma.documentAuditLog.findMany({
    where: { envelopeId, type: { startsWith: 'DOCUMENT_ACCESS_AUTH_2FA_' } },
    orderBy: { createdAt: 'asc' },
  });

  return auditLogs.map((auditLog) => {
    const { recipientId, method } = auditLog.data as Record<string, unknown>;

    return { type: auditLog.type, recipientId, method };
  });
};

const openTwoFactorStep = async (page: Page, recipient: Pick<Recipient, 'token'> & { fields: { id: number }[] }) => {
  await page.goto(`/sign/${recipient.token}`);
  await expect(page.getByRole('heading', { name: 'Sign Document' })).toBeVisible();

  await signSignaturePad(page);

  for (const field of recipient.fields) {
    await page.locator(`#field-${field.id}`).getByRole('button').click();
    await expect(page.locator(`#field-${field.id}`)).toHaveAttribute('data-inserted', 'true');
  }

  await page.getByRole('button', { name: 'Complete' }).click();
  await page.getByRole('button', { name: 'Sign' }).click();

  return page.getByRole('dialog');
};

test('[DOCUMENT_AUTH]: recipient completes the document with the external 2FA code sent to the webhook of the sender', async ({
  page,
}) => {
  test.skip(!canDeliverToWebhookReceiver, NO_RECEIVER_REASON);

  const {
    owner,
    team,
    envelopeId,
    recipients: [recipient],
  } = await seedDocument([EXTERNAL], [FieldType.SIGNATURE]);

  const { receiver, webhook } = await seedReceiver({ userId: owner.id, teamId: team.id });

  const dialog = await openTwoFactorStep(page, recipient);

  // External-only recipients go straight to the code input; no email is offered or sent.
  await expect(dialog.getByText('The sender of this document has sent you a 6-digit verification code.')).toBeVisible();
  await expect(dialog.getByText('Email verification')).not.toBeVisible();

  await expect.poll(() => receiver.requests.length).toBe(1);

  const [request] = receiver.requests;
  const event = JSON.parse(request.body);

  expectValidWebhookSignature(request, webhook.secret ?? '');
  expect(request.headers['webhook-id']).toBe(event.id);

  // The exact shape: a new field such as the signing token of the recipient must not appear unnoticed.
  expect(event).toEqual({
    id: expect.stringMatching(/^evt_/),
    type: EVENT_TYPE,
    timestamp: expect.any(String),
    data: {
      envelopeId,
      recipientId: recipient.id,
      code: expect.stringMatching(/^\d{6}$/),
      expiresAt: expect.any(String),
    },
  });

  const msUntilExpiry = new Date(event.data.expiresAt).getTime() - Date.now();

  expect(msUntilExpiry).toBeGreaterThan(4 * 60_000);
  expect(msUntilExpiry).toBeLessThanOrEqual(5 * 60_000);

  const { code } = event.data;

  await dialog.getByLabel('2FA code').fill(code === '000000' ? '111111' : '000000');
  await dialog.getByRole('button', { name: 'Verify & Complete' }).click();
  await expect(dialog.getByText('Invalid verification code. Please try again.')).toBeVisible();

  await dialog.getByLabel('2FA code').fill(code);
  await dialog.getByRole('button', { name: 'Verify & Complete' }).click();
  await page.waitForURL(`/sign/${recipient.token}/complete`);

  const updatedRecipient = await prisma.recipient.findUniqueOrThrow({ where: { id: recipient.id } });
  expect(updatedRecipient.signingStatus).toBe(SigningStatus.SIGNED);

  expect(await find2FAAuditLogs(envelopeId)).toEqual([
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED', recipientId: recipient.id, method: 'external' },
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_FAILED', recipientId: recipient.id, method: 'external' },
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', recipientId: recipient.id, method: 'external' },
  ]);

  // The code is a credential, so the webhook logs keep each delivery without it.
  const webhookCalls = await prisma.webhookCall.findMany({ where: { webhookId: webhook.id } });
  expect(webhookCalls.length).toBeGreaterThan(0);
  expect(JSON.stringify(webhookCalls)).not.toContain(code);

  for (const webhookCall of webhookCalls) {
    expect(webhookCall.requestBody).toMatchObject({ data: { recipientId: recipient.id, code: '[redacted]' } });
  }
});

test('[DOCUMENT_AUTH]: recipient with email and external 2FA gets a code from the sender only after they choose it', async ({
  page,
}) => {
  test.skip(!canDeliverToWebhookReceiver, NO_RECEIVER_REASON);

  const {
    owner,
    team,
    envelopeId,
    recipients: [recipient],
  } = await seedDocument([['TWO_FACTOR_AUTH', 'EXTERNAL_TWO_FACTOR_AUTH']], [FieldType.SIGNATURE]);

  const { receiver } = await seedReceiver({ userId: owner.id, teamId: team.id });

  const dialog = await openTwoFactorStep(page, recipient);

  await expect(dialog.getByRole('heading', { name: 'Choose verification method' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Email verification/ })).toBeVisible();
  expect(receiver.requests).toHaveLength(0);

  await dialog.getByRole('button', { name: /Code from the sender/ }).click();
  await expect.poll(() => receiver.requests.length).toBe(1);

  await dialog.getByLabel('2FA code').fill(readCode(receiver, 0));
  await dialog.getByRole('button', { name: 'Verify & Complete' }).click();
  await page.waitForURL(`/sign/${recipient.token}/complete`);

  expect(await find2FAAuditLogs(envelopeId)).toEqual([
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED', recipientId: recipient.id, method: 'external' },
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', recipientId: recipient.id, method: 'external' },
  ]);
});

test('[DOCUMENT_AUTH]: recipient sees an error when the webhook fails and can ask for the code again', async ({
  page,
}) => {
  test.skip(!canDeliverToWebhookReceiver, NO_RECEIVER_REASON);

  const {
    owner,
    team,
    envelopeId,
    recipients: [recipient],
  } = await seedDocument([EXTERNAL], [FieldType.SIGNATURE]);

  const { receiver } = await seedReceiver({ userId: owner.id, teamId: team.id });

  receiver.respondWith({ status: 500 });

  const dialog = await openTwoFactorStep(page, recipient);

  await expect(dialog.getByText('We could not send your code.')).toBeVisible();
  expect(receiver.requests).toHaveLength(1);
  expect(await find2FAAuditLogs(envelopeId)).toEqual([]);

  receiver.respondWith({ status: 200 });

  await dialog.getByRole('button', { name: 'Resend code' }).click();
  await expect.poll(() => receiver.requests.length).toBe(2);
  await expect(dialog.getByText('We could not send your code.')).not.toBeVisible();

  await dialog.getByLabel('2FA code').fill(readCode(receiver, 1));
  await dialog.getByRole('button', { name: 'Verify & Complete' }).click();
  await page.waitForURL(`/sign/${recipient.token}/complete`);
});

test('[DOCUMENT_AUTH]: an external 2FA code is sent only for a pending recipient, to an enabled webhook of their team', async ({
  request,
}) => {
  test.skip(!canDeliverToWebhookReceiver, NO_RECEIVER_REASON);

  const {
    owner,
    team,
    envelopeId,
    documentId,
    recipients: [recipient, emailOnly],
  } = await seedDocument([EXTERNAL, ['TWO_FACTOR_AUTH']]);

  const otherTeam = await seedDocument([EXTERNAL]);

  // The team has no webhook yet, and the webhook of another team must not be used in its place.
  const { receiver: otherTeamReceiver } = await seedReceiver({
    userId: otherTeam.owner.id,
    teamId: otherTeam.team.id,
  });

  expect(await requestCode(request, recipient)).toBe(AppErrorCode.EXTERNAL_2FA_DELIVERY_FAILED);

  const { receiver, webhook } = await seedReceiver({ userId: owner.id, teamId: team.id, enabled: false });

  expect(await requestCode(request, recipient), 'disabled webhook').toBe(AppErrorCode.EXTERNAL_2FA_DELIVERY_FAILED);
  expect(receiver.requests).toHaveLength(0);

  await prisma.webhook.update({ where: { id: webhook.id }, data: { enabled: true } });

  // A redirect is a failure and is not followed, so the code cannot be led to another address.
  receiver.respondWith({ status: 302, headers: { location: `${receiver.origin}/moved` } });

  expect(await requestCode(request, recipient), 'redirect').toBe(AppErrorCode.EXTERNAL_2FA_DELIVERY_FAILED);
  expect(receiver.requests.map((received) => received.path)).toEqual(['/hook']);

  receiver.respondWith({ status: 200 });

  expect(await requestCode(request, recipient)).toBe('SENT');
  expect(receiver.requests).toHaveLength(2);

  expect(await requestCode(request, emailOnly), 'recipient without external 2FA').toBe(AppErrorCode.INVALID_REQUEST);
  expect(await requestCode(request, { id: emailOnly.id, token: 'unknown-token' })).toBe(AppErrorCode.NOT_FOUND);

  expect(
    await completeDocument(request, {
      documentId,
      recipient,
      accessAuthOptions: { type: 'EXTERNAL_TWO_FACTOR_AUTH', token: readCode(receiver, 1) },
    }),
  ).toBe('SIGNED');

  expect(await requestCode(request, recipient), 'signed recipient').toBe(AppErrorCode.RECIPIENT_ALREADY_SIGNED);

  expect(receiver.requests).toHaveLength(2);
  expect(otherTeamReceiver.requests).toHaveLength(0);

  expect(await find2FAAuditLogs(envelopeId)).toEqual([
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_REQUESTED', recipientId: recipient.id, method: 'external' },
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', recipientId: recipient.id, method: 'external' },
  ]);
});

test('[DOCUMENT_AUTH]: with sequential signing, an external 2FA code is sent only once it is the turn of the recipient', async ({
  request,
}) => {
  test.skip(!canDeliverToWebhookReceiver, NO_RECEIVER_REASON);

  const {
    owner,
    team,
    envelopeId,
    documentId,
    recipients: [first, second],
  } = await seedDocument([EXTERNAL, EXTERNAL]);

  await prisma.envelope.update({
    where: {
      id: envelopeId,
    },
    data: {
      documentMeta: {
        update: {
          signingOrder: DocumentSigningOrder.SEQUENTIAL,
        },
      },
      recipients: {
        update: [
          {
            where: {
              id: first.id,
            },
            data: {
              signingOrder: 1,
            },
          },
          {
            where: {
              id: second.id,
            },
            data: {
              signingOrder: 2,
            },
          },
        ],
      },
    },
  });

  const { receiver } = await seedReceiver({ userId: owner.id, teamId: team.id });

  expect(await requestCode(request, second)).toBe(AppErrorCode.RECIPIENT_OUT_OF_TURN);
  expect(receiver.requests).toHaveLength(0);

  const { code } = await External2FA.generateCode({ envelopeId, recipientId: first.id });

  expect(
    await completeDocument(request, {
      documentId,
      recipient: first,
      accessAuthOptions: { type: 'EXTERNAL_TWO_FACTOR_AUTH', token: code },
    }),
  ).toBe('SIGNED');

  expect(await requestCode(request, second)).toBe('SENT');
  expect(JSON.parse(receiver.requests[0].body).data.recipientId).toBe(second.id);
});

test('[DOCUMENT_AUTH]: completion refuses each code that is not the current external 2FA code of the recipient', async ({
  request,
}) => {
  const {
    envelopeId,
    documentId,
    recipients: [target, peer, emailOnly],
  } = await seedDocument([EXTERNAL, EXTERNAL, ['TWO_FACTOR_AUTH']]);

  const otherDocument = await seedDocument([EXTERNAL]);

  const external = async (recipientId: number, id = envelopeId, now?: number): Promise<TRecipientAccessAuth> => {
    const { code } = await External2FA.generateCode({ envelopeId: id, recipientId }, now);

    return { type: 'EXTERNAL_TWO_FACTOR_AUTH', token: code };
  };

  const peerCode = await external(peer.id);

  expect(await completeDocument(request, { documentId, recipient: peer, accessAuthOptions: peerCode })).toBe('SIGNED');

  expect(await completeDocument(request, { documentId, recipient: target })).toBe(AppErrorCode.UNAUTHORIZED);

  const invalidCodes = [
    {
      name: 'code of another recipient of the envelope',
      recipient: target,
      accessAuthOptions: peerCode,
      method: 'external',
    },
    {
      name: 'code of a recipient of another envelope',
      recipient: target,
      accessAuthOptions: await external(otherDocument.recipients[0].id, otherDocument.envelopeId),
      method: 'external',
    },
    {
      name: 'code that expired',
      recipient: target,
      accessAuthOptions: await external(target.id, envelopeId, Date.now() - 5 * 60_000),
      method: 'external',
    },
    {
      name: 'email code for a recipient with only external 2FA',
      recipient: target,
      accessAuthOptions: {
        type: 'TWO_FACTOR_AUTH',
        method: 'email',
        token: await generateTwoFactorTokenFromEmail({ envelopeId, email: target.identifierValue }),
      },
      method: 'email',
    },
    {
      name: 'external code for a recipient with only internal 2FA',
      recipient: emailOnly,
      accessAuthOptions: await external(emailOnly.id),
      method: 'external',
    },
  ] satisfies { name: string; recipient: Recipient; accessAuthOptions: TRecipientAccessAuth; method: string }[];

  for (const { name, recipient, accessAuthOptions } of invalidCodes) {
    expect(await completeDocument(request, { documentId, recipient, accessAuthOptions }), name).toBe(
      AppErrorCode.TWO_FACTOR_AUTH_FAILED,
    );
  }

  const signedRecipients = await prisma.recipient.findMany({
    where: { envelopeId, signingStatus: SigningStatus.SIGNED },
  });

  expect(signedRecipients.map((recipient) => recipient.id)).toEqual([peer.id]);

  expect(await find2FAAuditLogs(envelopeId)).toEqual([
    { type: 'DOCUMENT_ACCESS_AUTH_2FA_VALIDATED', recipientId: peer.id, method: 'external' },
    ...invalidCodes.map(({ recipient, method }) => ({
      type: 'DOCUMENT_ACCESS_AUTH_2FA_FAILED',
      recipientId: recipient.id,
      method,
    })),
  ]);
});

test('[DOCUMENT_AUTH]: a signed-in recipient cannot use account auth in place of the external 2FA code', async ({
  page,
}) => {
  const {
    envelopeId,
    documentId,
    recipients: [recipient],
  } = await seedDocument([['ACCOUNT', 'EXTERNAL_TWO_FACTOR_AUTH']]);

  const { user: recipientUser } = await seedUser();

  await prisma.recipient.update({
    where: {
      id: recipient.id,
    },
    data: {
      identifierValue: recipientUser.email,
    },
  });
  await apiSignin({ page, email: recipientUser.email });

  const { request } = page.context();

  expect(await completeDocument(request, { documentId, recipient, accessAuthOptions: { type: 'ACCOUNT' } })).toBe(
    AppErrorCode.TWO_FACTOR_AUTH_FAILED,
  );

  const { code } = await External2FA.generateCode({ envelopeId, recipientId: recipient.id });

  expect(
    await completeDocument(request, {
      documentId,
      recipient,
      accessAuthOptions: { type: 'EXTERNAL_TWO_FACTOR_AUTH', token: code },
    }),
  ).toBe('SIGNED');
});

test('[DOCUMENT_AUTH]: API v2 sends a document with external 2FA only when the team has an endpoint for the codes', async ({
  request,
}) => {
  const { user: owner, team } = await seedUser();

  const { token } = await createApiToken({ userId: owner.id, teamId: team.id, tokenName: 'owner', expiresIn: null });

  const postApi = async (route: string, options: { data?: unknown; multipart?: FormData }) =>
    await request.post(`${WEBAPP_BASE_URL}/api/v2/${route}`, {
      headers: { Authorization: `Bearer ${token}` },
      ...options,
    });

  const formData = new FormData();
  const pdf = fs.readFileSync(path.join(__dirname, '../../../../assets/example.pdf'));

  formData.append('payload', JSON.stringify({ type: EnvelopeType.DOCUMENT, title: 'External 2FA' }));
  formData.append('files', new File([pdf], 'example.pdf', { type: 'application/pdf' }));

  const createEnvelopeRes = await postApi('envelope/create', { multipart: formData });
  expect(createEnvelopeRes.status()).toBe(200);

  const { id: envelopeId } = await createEnvelopeRes.json();

  const createRecipientsRes = await postApi('envelope/recipient/create-many', {
    data: {
      envelopeId,
      data: [
        {
          email: seedTestEmail(),
          name: 'Signer',
          role: RecipientRole.SIGNER,
          accessAuth: EXTERNAL,
          actionAuth: [],
        },
      ],
    },
  });

  expect(createRecipientsRes.status()).toBe(200);

  const [recipient] = (await createRecipientsRes.json()).data;

  const envelopeItem = await prisma.envelopeItem.findFirstOrThrow({ where: { envelopeId } });

  const createFieldsRes = await postApi('envelope/field/create-many', {
    data: {
      envelopeId,
      data: [
        {
          recipientId: recipient.id,
          envelopeItemId: envelopeItem.id,
          type: FieldType.SIGNATURE,
          page: 1,
          positionX: 10,
          positionY: 10,
          width: 10,
          height: 10,
        },
      ],
    },
  });

  expect(createFieldsRes.status()).toBe(200);

  const withoutEndpointRes = await postApi('envelope/distribute', { data: { envelopeId } });

  expect(withoutEndpointRes.status()).toBe(400);
  expect((await withoutEndpointRes.json()).message).toContain('no endpoint for the codes');

  const draftEnvelope = await prisma.envelope.findUniqueOrThrow({ where: { id: envelopeId } });
  expect(draftEnvelope.status).toBe('DRAFT');

  // The URL is never called here; sending only needs the subscription to exist.
  await seedWebhookV2({
    webhookUrl: 'https://example.invalid/hook',
    events: [EVENT_TYPE],
    userId: owner.id,
    teamId: team.id,
  });

  const withEndpointRes = await postApi('envelope/distribute', { data: { envelopeId } });

  expect(withEndpointRes.status()).toBe(200);
});

test('[DOCUMENT_AUTH]: document settings keep external 2FA that was set through the API but do not offer it', async ({
  page,
}) => {
  const { user: owner, team } = await seedUser();

  const externalDocument = await seedBlankDocument(owner, team.id, {
    createDocumentOptions: {
      authOptions: createDocumentAuthOptions({ globalAccessAuth: EXTERNAL, globalActionAuth: [] }),
    },
  });

  const plainDocument = await seedBlankDocument(owner, team.id);

  await apiSignin({
    page,
    email: owner.email,
    redirectPath: `/t/${team.url}/documents/${plainDocument.id}/edit`,
  });

  await page.getByTestId('documentAccessSelectValue').click();
  await expect(page.getByRole('option').filter({ hasText: 'Require account' })).toBeVisible();
  await expect(page.getByRole('option').filter({ hasText: 'Require external 2FA' })).not.toBeVisible();

  await page.goto(`/t/${team.url}/documents/${externalDocument.id}/edit`);
  await expect(page.getByTestId('documentAccessSelectValue')).toContainText('Require external 2FA');

  await page.getByLabel('Title').fill('Saved from the settings page');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Add Signers' })).toBeVisible();

  const savedDocument = await prisma.envelope.findUniqueOrThrow({ where: { id: externalDocument.id } });

  expect(savedDocument.title).toBe('Saved from the settings page');
  expect(ZDocumentAuthOptionsSchema.parse(savedDocument.authOptions).globalAccessAuth).toEqual(EXTERNAL);
});

test('[DOCUMENT_AUTH]: recipient cannot try more than 5 2FA codes in 15 minutes', async ({ request }) => {
  test.skip(process.env.DANGEROUS_BYPASS_RATE_LIMITS === 'true', 'Rate limits are bypassed');
  test.setTimeout(120_000);

  const {
    envelopeId,
    documentId,
    recipients: [recipient],
  } = await seedDocument([EXTERNAL]);

  const { code } = await External2FA.generateCode({ envelopeId, recipientId: recipient.id });
  const wrongCode = code === '000000' ? '111111' : '000000';

  // The limit counts in fixed 15-minute buckets. When a reset is close, wait for it so that all attempts share one bucket.
  const windowMs = 15 * 60_000;
  const msToNextBucket = windowMs - (Date.now() % windowMs);

  if (msToNextBucket < 60_000) {
    await sleep(msToNextBucket + 100);
  }

  const complete = async (token: string) =>
    await completeDocument(request, {
      documentId,
      recipient,
      accessAuthOptions: { type: 'EXTERNAL_TWO_FACTOR_AUTH', token },
    });

  for (let attempt = 1; attempt <= 5; attempt++) {
    expect(await complete(wrongCode)).toBe(AppErrorCode.TWO_FACTOR_AUTH_FAILED);
  }

  expect(await complete(code)).toBe(AppErrorCode.TOO_MANY_REQUESTS);

  const updatedRecipient = await prisma.recipient.findUniqueOrThrow({ where: { id: recipient.id } });
  expect(updatedRecipient.signingStatus).toBe(SigningStatus.NOT_SIGNED);
});
