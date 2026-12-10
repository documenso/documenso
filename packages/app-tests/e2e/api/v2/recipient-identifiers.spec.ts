import fs from 'node:fs';
import path from 'node:path';
import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { DEFAULT_ENVELOPE_REMINDER_SETTINGS } from '@documenso/lib/constants/envelope-reminder';
import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import { ZDocumentAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import { parseDocumentAuditLogData } from '@documenso/lib/utils/document-audit-logs';
import { mapSecondaryIdToDocumentId, mapSecondaryIdToTemplateId } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, RecipientRole, SendStatus } from '@documenso/prisma/client';
import { seedBlankDocument } from '@documenso/prisma/seed/documents';
import type { TCreateEnvelopePayload } from '@documenso/trpc/server/envelope-router/create-envelope.types';
import { type APIRequestContext, type APIResponse, expect, test } from '@playwright/test';

import {
  apiCreateTestContext,
  apiSeedDraftDocument,
  apiSeedPendingDocument,
  apiSeedTemplate,
} from '../../fixtures/api-seeds';

const baseUrl = `${NEXT_PUBLIC_WEBAPP_URL()}/api/v2-beta`;

const examplePdf = fs.readFileSync(path.join(__dirname, '../../../../../assets/example.pdf'));

const PHONE_NUMBER = '+61412345678';

const RECIPIENT_EMAIL = 'email-signer@test.documenso.com';

const EMAIL_SIGNER = {
  email: RECIPIENT_EMAIL,
  name: 'Email Signer',
};

const PHONE_SIGNER = {
  identifierType: 'phone',
  identifierValue: PHONE_NUMBER,
  name: 'Phone Signer',
  role: RecipientRole.SIGNER,
} satisfies NonNullable<TCreateEnvelopePayload['recipients']>[number];

const postCreateEnvelope = async (
  request: APIRequestContext,
  token: string,
  payload: Omit<TCreateEnvelopePayload, 'type' | 'title'>,
) => {
  const formData = new FormData();

  formData.append(
    'payload',
    JSON.stringify({
      type: EnvelopeType.DOCUMENT,
      title: 'Recipient identifiers',
      ...payload,
    } satisfies TCreateEnvelopePayload),
  );

  formData.append('files', new File([examplePdf], 'example.pdf', { type: 'application/pdf' }));

  return await request.post(`${baseUrl}/envelope/create`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: formData,
  });
};

const expectBadRequest = async (res: APIResponse, message: string) => {
  expect(res.status()).toBe(400);
  expect(await res.text()).toContain(message);
};

test.describe.configure({
  mode: 'parallel',
});

test.describe('API V2 recipient identifiers', () => {
  test('returns the identifier, and an empty legacy email for a phone recipient', async ({ request }) => {
    const { envelope } = await apiSeedDraftDocument(request, {
      recipients: [EMAIL_SIGNER, PHONE_SIGNER],
    });

    expect(envelope.recipients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          identifierType: 'email',
          identifierValue: RECIPIENT_EMAIL,
          email: RECIPIENT_EMAIL,
        }),
        expect.objectContaining({
          identifierType: 'phone',
          identifierValue: PHONE_NUMBER,
          email: '',
        }),
      ]),
    );
  });

  test('issues a signing link to a phone recipient instead of an email', async ({ request }) => {
    const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
      meta: {
        reminderSettings: DEFAULT_ENVELOPE_REMINDER_SETTINGS,
      },
      recipients: [EMAIL_SIGNER, PHONE_SIGNER],
    });

    const emailRecipient = distributeResult.recipients.find((recipient) => recipient.name === EMAIL_SIGNER.name);
    const phoneRecipient = distributeResult.recipients.find((recipient) => recipient.name === PHONE_SIGNER.name);

    if (!emailRecipient || !phoneRecipient) {
      throw new Error('Distributed recipients not found');
    }

    expect(phoneRecipient).toMatchObject({
      identifierType: 'phone',
      identifierValue: PHONE_NUMBER,
      email: '',
    });

    // Signing requests are sent by background jobs, so the audit logs land after distribute returns.
    await expect(async () => {
      const auditLogs = await prisma.documentAuditLog.findMany({
        where: {
          envelopeId: envelope.id,
          type: {
            in: [DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT, DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_LINK_ISSUED],
          },
        },
      });

      const sendLogs = auditLogs
        .map(parseDocumentAuditLogData)
        .flatMap((log) =>
          log.type === DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT ||
          log.type === DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_LINK_ISSUED
            ? [{ type: log.type, recipientId: log.data.recipientId }]
            : [],
        );

      expect(sendLogs).toHaveLength(2);
      expect(sendLogs).toEqual(
        expect.arrayContaining([
          { type: DOCUMENT_AUDIT_LOG_TYPE.EMAIL_SENT, recipientId: emailRecipient.id },
          { type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_RECIPIENT_LINK_ISSUED, recipientId: phoneRecipient.id },
        ]),
      );
    }).toPass({ timeout: 30_000 });

    const sentRecipients = await prisma.recipient.findMany({
      where: {
        envelopeId: envelope.id,
      },
    });

    const sentEmailRecipient = sentRecipients.find((recipient) => recipient.id === emailRecipient.id);
    const sentPhoneRecipient = sentRecipients.find((recipient) => recipient.id === phoneRecipient.id);

    expect(sentEmailRecipient?.nextReminderAt).not.toBeNull();

    // Reminders are emails, so the phone recipient is issued the link without any being scheduled.
    expect(sentPhoneRecipient?.sendStatus).toBe(SendStatus.SENT);
    expect(sentPhoneRecipient?.nextReminderAt).toBeNull();
  });

  const REJECTED_CREATE_PAYLOADS: Array<{
    title: string;
    payload: Omit<TCreateEnvelopePayload, 'type' | 'title'>;
    error: string;
  }> = [
    {
      title: 'a phone recipient on a document that only allows email',
      payload: {
        meta: {
          allowedRecipientIdentifiers: ['email'],
        },
        recipients: [PHONE_SIGNER],
      },
      error: 'Recipients identified by phone are not allowed on this document',
    },
    {
      title: 'a phone recipient on a document with recipient authentication',
      payload: {
        globalAccessAuth: ['ACCOUNT'],
        recipients: [PHONE_SIGNER],
      },
      error: 'Recipient authentication requires an email',
    },
    {
      title: 'a phone number that is not in E.164 format',
      payload: {
        recipients: [
          {
            ...PHONE_SIGNER,
            identifierValue: '0412 345 678',
          },
        ],
      },
      error: 'expected E.164 format',
    },
  ];

  for (const { title, payload, error } of REJECTED_CREATE_PAYLOADS) {
    test(`rejects creating an envelope with ${title}`, async ({ request }) => {
      const { token, team } = await apiCreateTestContext('e2e-recipient-identifiers-rejected');

      await expectBadRequest(await postCreateEnvelope(request, token, payload), error);

      const envelopeCount = await prisma.envelope.count({
        where: {
          teamId: team.id,
        },
      });

      expect(envelopeCount).toBe(0);
    });
  }

  test('rejects team default recipients on a document that only allows phone', async ({ request }) => {
    const { user, team, token } = await apiCreateTestContext('e2e-recipient-identifiers-default-recipients');

    await prisma.team.update({
      where: {
        id: team.id,
      },
      data: {
        teamGlobalSettings: {
          update: {
            defaultRecipients: [
              {
                email: user.email,
                name: 'Default Recipient',
                role: RecipientRole.CC,
              },
            ],
          },
        },
      },
    });

    const res = await postCreateEnvelope(request, token, {
      meta: {
        allowedRecipientIdentifiers: ['phone'],
      },
      recipients: [PHONE_SIGNER],
    });

    await expectBadRequest(res, 'Default recipients are identified by email');

    const envelopeCount = await prisma.envelope.count({
      where: {
        teamId: team.id,
      },
    });

    expect(envelopeCount).toBe(0);
  });

  test('rejects a phone recipient on a V1 envelope', async ({ request }) => {
    const { user, team, token } = await apiCreateTestContext('e2e-recipient-identifiers-v1');

    const envelope = await seedBlankDocument(user, team.id, {
      internalVersion: 1,
    });

    const res = await request.post(`${baseUrl}/envelope/recipient/create-many`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        envelopeId: envelope.id,
        data: [PHONE_SIGNER],
      },
    });

    await expectBadRequest(res, 'Phone recipients are only supported on V2 envelopes');

    const recipientCount = await prisma.recipient.count({
      where: {
        envelopeId: envelope.id,
      },
    });

    expect(recipientCount).toBe(0);
  });

  test('rejects narrowing the allowed identifier types while a phone recipient uses one', async ({ request }) => {
    const { envelope, token } = await apiSeedDraftDocument(request, {
      recipients: [PHONE_SIGNER],
    });

    const res = await request.post(`${baseUrl}/envelope/update`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        envelopeId: envelope.id,
        meta: {
          allowedRecipientIdentifiers: ['email'],
        },
      },
    });

    await expectBadRequest(res, 'Recipients identified by phone are not allowed on this document');

    const { documentMeta } = await prisma.envelope.findUniqueOrThrow({
      where: {
        id: envelope.id,
      },
      include: {
        documentMeta: true,
      },
    });

    expect(documentMeta.allowedRecipientIdentifiers).toEqual(['email', 'phone']);
  });

  test('rejects adding recipient auth while a phone recipient exists', async ({ request }) => {
    const { envelope, token } = await apiSeedDraftDocument(request, {
      recipients: [PHONE_SIGNER],
    });

    const res = await request.post(`${baseUrl}/envelope/update`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        envelopeId: envelope.id,
        data: {
          globalAccessAuth: ['ACCOUNT'],
        },
      },
    });

    await expectBadRequest(res, 'Recipient authentication requires an email');

    const { authOptions } = await prisma.envelope.findUniqueOrThrow({
      where: {
        id: envelope.id,
      },
    });

    expect(ZDocumentAuthOptionsSchema.parse(authOptions).globalAccessAuth).toEqual([]);
  });

  test('rejects replacing a phone recipient through the deprecated /template/use', async ({ request }) => {
    const {
      envelope: template,
      token,
      team,
    } = await apiSeedTemplate(request, {
      recipients: [PHONE_SIGNER],
    });

    const res = await request.post(`${baseUrl}/template/use`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        templateId: mapSecondaryIdToTemplateId(template.secondaryId),
        recipients: [
          {
            id: template.recipients[0].id,
            email: 'replacement@test.documenso.com',
            name: 'Replacement Signer',
          },
        ],
      },
    });

    await expectBadRequest(res, 'is not identified by an email');

    const documentCount = await prisma.envelope.count({
      where: {
        teamId: team.id,
        type: EnvelopeType.DOCUMENT,
      },
    });

    expect(documentCount).toBe(0);
  });

  test('rejects setting an email on a phone recipient through the deprecated /document/recipient/update', async ({
    request,
  }) => {
    const { envelope, token } = await apiSeedDraftDocument(request, {
      recipients: [PHONE_SIGNER],
    });

    const [phoneRecipient] = envelope.recipients;

    const res = await request.post(`${baseUrl}/document/recipient/update`, {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        documentId: mapSecondaryIdToDocumentId(envelope.secondaryId),
        recipient: {
          id: phoneRecipient.id,
          email: 'replacement@test.documenso.com',
        },
      },
    });

    await expectBadRequest(res, 'is not identified by an email');

    const { identifierType, identifierValue } = await prisma.recipient.findUniqueOrThrow({
      where: {
        id: phoneRecipient.id,
      },
    });

    expect({ identifierType, identifierValue }).toEqual({ identifierType: 'phone', identifierValue: PHONE_NUMBER });
  });
});
