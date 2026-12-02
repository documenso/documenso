import fs from 'node:fs';
import path from 'node:path';
import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { createApiToken } from '@documenso/lib/server-only/public-api/create-api-token';
import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { EnvelopeType, FieldType, RecipientRole } from '@documenso/prisma/client';
import { seedDraftDocument } from '@documenso/prisma/seed/documents';
import { seedUser } from '@documenso/prisma/seed/users';
import type { TCreateEnvelopeResponse } from '@documenso/trpc/server/envelope-router/create-envelope.types';
import { type APIRequestContext, expect, test } from '@playwright/test';

const baseUrl = `${NEXT_PUBLIC_WEBAPP_URL()}/api/v2-beta`;

test.describe.configure({ mode: 'parallel' });

const createTextFieldWithoutMeta = async ({
  request,
  token,
  envelopeId,
  pageY,
}: {
  request: APIRequestContext;
  token: string;
  envelopeId: string;
  pageY: number;
}) => {
  const envelope = await prisma.envelope.findUniqueOrThrow({
    where: { id: envelopeId },
    include: { recipients: true },
  });

  const res = await request.post(`${baseUrl}/document/field/create`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      documentId: mapSecondaryIdToDocumentId(envelope.secondaryId),
      field: {
        type: FieldType.TEXT,
        recipientId: envelope.recipients[0].id,
        pageNumber: 1,
        pageX: 10,
        pageY,
        width: 20,
        height: 5,
      },
    },
  });

  expect(res.ok()).toBeTruthy();
};

test('text fields created via the envelope API without an overflow mode default to auto', async ({ request }) => {
  const { user, team } = await seedUser();
  const { token } = await createApiToken({ userId: user.id, teamId: team.id, tokenName: 'overflow', expiresIn: null });

  const textField = { type: FieldType.TEXT, identifier: 0, page: 1, positionX: 10, width: 20, height: 5 };

  const formData = new FormData();

  formData.append(
    'payload',
    JSON.stringify({
      type: EnvelopeType.DOCUMENT,
      title: 'Overflow defaults',
      recipients: [
        {
          email: user.email,
          name: user.name ?? '',
          role: RecipientRole.SIGNER,
          fields: [
            { ...textField, positionY: 10, fieldMeta: { type: 'text', label: 'Partial meta' } },
            { ...textField, positionY: 20 },
            { ...textField, positionY: 30, fieldMeta: { type: 'text', overflow: 'crop' } },
          ],
        },
      ],
    }),
  );

  formData.append(
    'files',
    new File([fs.readFileSync(path.join(__dirname, '../../../../../assets/field-font-alignment.pdf'))], 'file.pdf', {
      type: 'application/pdf',
    }),
  );

  const createRes = await request.post(`${baseUrl}/envelope/create`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: formData,
  });

  expect(createRes.ok()).toBeTruthy();

  const { id: envelopeId } = (await createRes.json()) as TCreateEnvelopeResponse;

  const fields = await prisma.field.findMany({ where: { envelopeId } });

  const overflowByPositionY = Object.fromEntries(
    fields.map((field) => [Number(field.positionY), (field.fieldMeta as { overflow?: string } | null)?.overflow]),
  );

  expect(overflowByPositionY).toEqual({ 10: 'auto', 20: 'auto', 30: 'crop' });
});

test('the deprecated document field API does not add field meta to fields created without it', async ({ request }) => {
  const { user, team } = await seedUser();
  const { token } = await createApiToken({ userId: user.id, teamId: team.id, tokenName: 'overflow', expiresIn: null });

  const document = await seedDraftDocument(user, team.id, ['recipient@documenso.com'], { internalVersion: 2 });

  await createTextFieldWithoutMeta({ request, token, envelopeId: document.id, pageY: 40 });

  const textField = await prisma.field.findFirstOrThrow({
    where: { envelopeId: document.id, type: FieldType.TEXT },
  });

  expect(textField.fieldMeta).toBeNull();
});
