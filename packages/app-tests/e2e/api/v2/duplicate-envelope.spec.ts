import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { prisma } from '@documenso/prisma';
import { seedUser } from '@documenso/prisma/seed/users';
import type { TDuplicateEnvelopeResponse } from '@documenso/trpc/server/envelope-router/duplicate-envelope.types';
import type { TUseEnvelopeResponse } from '@documenso/trpc/server/envelope-router/use-envelope.types';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { FieldType } from '@prisma/client';

import { apiCreateTestContext, apiDistributeEnvelope, apiSeedDraftDocument } from '../../fixtures/api-seeds';
import { apiSignin, WEBAPP_ORIGIN_HEADERS } from '../../fixtures/authentication';

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();
const API_BASE_URL = `${WEBAPP_BASE_URL}/api/v2-beta`;

const ATTACHMENT = { type: 'link', label: 'Terms', data: 'https://example.com/terms' } as const;

const PROTECTED_SETTINGS = {
  recipientAuth: [{ accessAuth: ['ACCOUNT'], actionAuth: ['PASSWORD'] }],
  attachments: [ATTACHMENT],
};

test.describe.configure({
  mode: 'parallel',
});

test('envelope/duplicate keeps the recipient auth and attachments', async ({ page, request }) => {
  const { user: signer } = await seedUser();
  const { sourceId, token } = await seedProtectedDocument(request, signer.email);

  const res = await request.post(`${API_BASE_URL}/envelope/duplicate`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { envelopeId: sourceId },
  });

  expect(res.ok(), await res.text()).toBeTruthy();

  const { id: copyId }: TDuplicateEnvelopeResponse = await res.json();

  expect(await getProtectedSettings(copyId)).toEqual(PROTECTED_SETTINGS);

  await apiDistributeEnvelope(request, token, copyId, { distributionMethod: 'NONE' });

  const field = await prisma.field.findFirstOrThrow({
    where: {
      envelopeId: copyId,
    },
    include: {
      recipient: true,
    },
  });

  const signInput = {
    token: field.recipient.token,
    fieldId: field.id,
    fieldValue: { type: FieldType.SIGNATURE, value: 'Signer' },
  };

  // Holding the signing link is not enough to sign the copy.
  const anonymousRes = await trpcMutation(request, 'envelope.field.sign', signInput);

  expect(anonymousRes.status()).toBe(401);
  expect(await isFieldInserted(field.id)).toBe(false);

  await apiSignin({ page, email: signer.email });

  const signerRes = await trpcMutation(page.context().request, 'envelope.field.sign', {
    ...signInput,
    authOptions: { type: 'PASSWORD', password: 'password' },
  });

  expect(signerRes.ok(), await signerRes.text()).toBeTruthy();
  expect(await isFieldInserted(field.id)).toBe(true);
});

test('envelope.saveAsTemplate keeps the recipient auth and attachments', async ({ page, request }) => {
  const { user: signer } = await seedUser();
  const { sourceId, token, user, team } = await seedProtectedDocument(request, signer.email);

  await apiSignin({ page, email: user.email });

  const saveRes = await trpcMutation(
    page.context().request,
    'envelope.saveAsTemplate',
    { envelopeId: sourceId, includeRecipients: true, includeFields: true },
    { 'x-team-id': String(team.id) },
  );

  expect(saveRes.ok(), await saveRes.text()).toBeTruthy();

  const templateId: string = (await saveRes.json()).result.data.json.id;

  expect(await getProtectedSettings(templateId)).toEqual(PROTECTED_SETTINGS);

  const formData = new FormData();

  formData.append('payload', JSON.stringify({ envelopeId: templateId }));

  const useRes = await request.post(`${API_BASE_URL}/envelope/use`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: formData,
  });

  expect(useRes.ok(), await useRes.text()).toBeTruthy();

  const { id: documentId }: TUseEnvelopeResponse = await useRes.json();

  expect(await getProtectedSettings(documentId)).toEqual(PROTECTED_SETTINGS);
});

const seedProtectedDocument = async (request: APIRequestContext, signerEmail: string) => {
  const context = await apiCreateTestContext('e2e-duplicate-envelope');

  // Action auth is only available to organisations with the 21 CFR Part 11 flag.
  await prisma.organisationClaim.updateMany({
    where: {
      organisation: {
        id: context.team.organisationId,
      },
    },
    data: {
      flags: {
        cfr21: true,
      },
    },
  });

  const { envelope } = await apiSeedDraftDocument(request, {
    context,
    recipients: [{ email: signerEmail, name: 'Signer', accessAuth: ['ACCOUNT'], actionAuth: ['PASSWORD'] }],
    fieldsPerRecipient: [[{ type: FieldType.SIGNATURE }]],
  });

  await prisma.envelopeAttachment.create({
    data: {
      ...ATTACHMENT,
      envelopeId: envelope.id,
    },
  });

  expect(await getProtectedSettings(envelope.id)).toEqual(PROTECTED_SETTINGS);

  return { ...context, sourceId: envelope.id };
};

const getProtectedSettings = async (envelopeId: string) => {
  const { recipients, envelopeAttachments } = await prisma.envelope.findUniqueOrThrow({
    where: {
      id: envelopeId,
    },
    include: {
      recipients: true,
      envelopeAttachments: true,
    },
  });

  return {
    recipientAuth: recipients.map(({ authOptions }) => authOptions),
    attachments: envelopeAttachments.map(({ type, label, data }) => ({ type, label, data })),
  };
};

const isFieldInserted = async (fieldId: number) => {
  const { inserted } = await prisma.field.findUniqueOrThrow({
    where: {
      id: fieldId,
    },
  });

  return inserted;
};

const trpcMutation = async (
  request: APIRequestContext,
  procedure: string,
  input: Record<string, unknown>,
  headers: Record<string, string> = {},
) =>
  await request.post(`${WEBAPP_BASE_URL}/api/trpc/${procedure}`, {
    headers: { ...WEBAPP_ORIGIN_HEADERS, 'content-type': 'application/json', ...headers },
    data: JSON.stringify({ json: input }),
  });
