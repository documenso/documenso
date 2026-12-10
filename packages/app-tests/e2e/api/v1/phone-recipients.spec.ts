import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { mapSecondaryIdToDocumentId, mapSecondaryIdToTemplateId } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { EnvelopeType } from '@documenso/prisma/client';
import { expect, test } from '@playwright/test';

import { apiSeedDraftDocument, apiSeedTemplate } from '../../fixtures/api-seeds';

const API_BASE_URL = `${NEXT_PUBLIC_WEBAPP_URL()}/api/v1`;

const EMAIL_RECIPIENT = {
  email: 'email-signer@test.documenso.com',
  name: 'Email Signer',
};

const PHONE_RECIPIENT = {
  identifierType: 'phone' as const,
  identifierValue: '+61412345678',
  name: 'Phone Signer',
};

const REPLACEMENT_EMAIL = 'replacement@test.documenso.com';

test.describe.configure({
  mode: 'parallel',
});

test.describe('API V1 phone recipients', () => {
  test('returns a phone recipient with its identifier and an empty email when reading a document', async ({
    request,
  }) => {
    const { envelope, token } = await apiSeedDraftDocument(request, {
      recipients: [EMAIL_RECIPIENT, PHONE_RECIPIENT],
    });

    const res = await request.get(`${API_BASE_URL}/documents/${mapSecondaryIdToDocumentId(envelope.secondaryId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status()).toBe(200);

    const { recipients } = await res.json();

    expect(recipients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: EMAIL_RECIPIENT.name,
          email: EMAIL_RECIPIENT.email,
          identifierType: 'email',
          identifierValue: EMAIL_RECIPIENT.email,
        }),
        expect.objectContaining({
          ...PHONE_RECIPIENT,
          email: '',
        }),
      ]),
    );
  });

  test('returns templates that have a phone recipient', async ({ request }) => {
    const { envelope: template, token } = await apiSeedTemplate(request, {
      recipients: [PHONE_RECIPIENT],
    });

    const templateId = mapSecondaryIdToTemplateId(template.secondaryId);

    const listRes = await request.get(`${API_BASE_URL}/templates`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(listRes.status()).toBe(200);

    const { templates } = await listRes.json();

    expect(templates.map((listedTemplate: { id: number }) => listedTemplate.id)).toEqual([templateId]);
    expect(templates[0].Recipient).toEqual([
      expect.objectContaining({
        email: '',
        identifierType: PHONE_RECIPIENT.identifierType,
        identifierValue: PHONE_RECIPIENT.identifierValue,
      }),
    ]);

    const getRes = await request.get(`${API_BASE_URL}/templates/${templateId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(getRes.status()).toBe(200);

    const fetchedTemplate = await getRes.json();

    expect(fetchedTemplate.Recipient).toEqual([
      expect.objectContaining({
        email: '',
        identifierType: PHONE_RECIPIENT.identifierType,
        identifierValue: PHONE_RECIPIENT.identifierValue,
      }),
    ]);
  });

  // Requests can only send an email, so replacing a phone recipient would change its type.
  const REPLACE_PHONE_RECIPIENT_REQUESTS = [
    {
      path: 'create-document',
      getBody: () => ({
        title: 'From a phone template',
        recipients: [
          {
            name: 'Replacement Signer',
            email: REPLACEMENT_EMAIL,
          },
        ],
      }),
    },
    {
      path: 'generate-document',
      getBody: (recipientId: number) => ({
        recipients: [
          {
            id: recipientId,
            name: 'Replacement Signer',
            email: REPLACEMENT_EMAIL,
          },
        ],
      }),
    },
  ];

  for (const { path, getBody } of REPLACE_PHONE_RECIPIENT_REQUESTS) {
    test(`returns 400 from /templates/:templateId/${path} when replacing a phone recipient`, async ({ request }) => {
      const {
        envelope: template,
        token,
        team,
      } = await apiSeedTemplate(request, {
        recipients: [PHONE_RECIPIENT],
      });

      const res = await request.post(
        `${API_BASE_URL}/templates/${mapSecondaryIdToTemplateId(template.secondaryId)}/${path}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          data: getBody(template.recipients[0].id),
        },
      );

      expect(res.status()).toBe(400);
      expect((await res.json()).message).toContain('is not identified by an email');

      const documentCount = await prisma.envelope.count({
        where: {
          teamId: team.id,
          type: EnvelopeType.DOCUMENT,
        },
      });

      expect(documentCount).toBe(0);
    });
  }

  test('keeps a phone recipient that is not replaced when generating a document from a template', async ({
    request,
  }) => {
    const { envelope: template, token } = await apiSeedTemplate(request, {
      recipients: [EMAIL_RECIPIENT, PHONE_RECIPIENT],
    });

    const emailTemplateRecipient = template.recipients.find((recipient) => recipient.name === EMAIL_RECIPIENT.name);

    if (!emailTemplateRecipient) {
      throw new Error('Email template recipient not found');
    }

    const res = await request.post(
      `${API_BASE_URL}/templates/${mapSecondaryIdToTemplateId(template.secondaryId)}/generate-document`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          recipients: [
            {
              id: emailTemplateRecipient.id,
              name: 'Replacement Signer',
              email: REPLACEMENT_EMAIL,
            },
          ],
        },
      },
    );

    expect(res.status()).toBe(200);

    const { recipients } = await res.json();

    expect(recipients).toHaveLength(2);
    expect(recipients).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          email: REPLACEMENT_EMAIL,
          identifierType: 'email',
          identifierValue: REPLACEMENT_EMAIL,
        }),
        expect.objectContaining({
          ...PHONE_RECIPIENT,
          email: '',
        }),
      ]),
    );
  });
});
