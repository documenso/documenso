import { DOCUMENT_AUDIT_LOG_TYPE, RECIPIENT_DIFF_TYPE } from '@documenso/lib/types/document-audit-logs';
import { parseDocumentAuditLogData } from '@documenso/lib/utils/document-audit-logs';
import { prisma } from '@documenso/prisma';
import { expect, test } from '@playwright/test';
import { FieldType, SigningStatus } from '@prisma/client';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import {
  clickSigningField,
  expectFieldsRemaining,
  getCompleteButton,
  openSigningPage,
  setupTypedSignature,
} from '../fixtures/envelope-signing';

const PHONE_NUMBER = '+61412345678';

const EMAIL_FIELD_VALUE = 'typed-by-phone-signer@test.documenso.com';

test('a phone recipient signs and completes without being asked for an email', async ({ page, request }) => {
  const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
    recipients: [
      {
        identifierType: 'phone',
        identifierValue: PHONE_NUMBER,
        name: 'Phone Signer',
      },
    ],
    fieldsPerRecipient: [
      [
        { type: FieldType.SIGNATURE, page: 1, positionX: 5, positionY: 5, width: 10, height: 5 },
        { type: FieldType.EMAIL, page: 1, positionX: 5, positionY: 15, width: 10, height: 5 },
      ],
    ],
  });

  const [{ id: recipientId, token }] = distributeResult.recipients;

  const signatureField = envelope.fields.find((field) => field.type === FieldType.SIGNATURE);
  const emailField = envelope.fields.find((field) => field.type === FieldType.EMAIL);

  if (!signatureField || !emailField) {
    throw new Error('Seeded fields not found');
  }

  const canvas = await openSigningPage(page, `/sign/${token}`);

  // A phone recipient has no email to prefill the EMAIL field with.
  await expectFieldsRemaining(page, 2);

  await setupTypedSignature(page);
  await clickSigningField(canvas, signatureField);

  await clickSigningField(canvas, emailField);
  await expect(page.getByRole('heading', { name: 'Enter Email' })).toBeVisible();
  await page.getByRole('dialog').getByRole('textbox').fill(EMAIL_FIELD_VALUE);
  await page.getByRole('dialog').getByRole('button', { name: 'Enter' }).click();

  await expectFieldsRemaining(page, 0);

  await getCompleteButton(page).click();

  const completeDialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: 'Are you sure?' }),
  });

  // The Sign button proves the dialog body rendered. Counting every textbox instead of looking up one label
  // catches an email input whatever it's labelled.
  await expect(completeDialog.getByRole('button', { name: 'Sign' })).toBeVisible();
  await expect(completeDialog.getByRole('textbox')).toHaveCount(0);

  await completeDialog.getByRole('button', { name: 'Sign' }).click();

  await page.waitForURL(`/sign/${token}/complete`);
  await expect(page.getByText('Everyone has signed! You can now download the signed document.')).toBeVisible({
    timeout: 30_000,
  });

  const recipient = await prisma.recipient.findUniqueOrThrow({
    where: {
      id: recipientId,
    },
    include: {
      fields: true,
    },
  });

  // The EMAIL field value stays a field value. Only blank email recipients take their email from it.
  expect(recipient).toMatchObject({ identifierType: 'phone', identifierValue: PHONE_NUMBER });
  expect(recipient.fields.find((field) => field.id === emailField.id)?.customText).toBe(EMAIL_FIELD_VALUE);
});

test('a phone recipient without a number enters their mobile number when completing', async ({ page, request }) => {
  const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
    recipients: [
      {
        identifierType: 'phone',
        identifierValue: '',
        name: 'Phone Signer',
      },
    ],
    fieldsPerRecipient: [[{ type: FieldType.SIGNATURE, page: 1, positionX: 5, positionY: 5, width: 10, height: 5 }]],
  });

  const [{ id: recipientId, token }] = distributeResult.recipients;

  const signatureField = envelope.fields.find((field) => field.type === FieldType.SIGNATURE);

  if (!signatureField) {
    throw new Error('Seeded signature field not found');
  }

  const canvas = await openSigningPage(page, `/sign/${token}`);

  await setupTypedSignature(page);
  await clickSigningField(canvas, signatureField);
  await expectFieldsRemaining(page, 0);

  await getCompleteButton(page).click();

  const completeDialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: 'Are you sure?' }),
  });

  await completeDialog.getByRole('textbox', { name: 'Your Phone' }).fill('+61 412 345 678');

  // Only a phone number can be entered, so there's no email or phone picker.
  await expect(completeDialog.getByRole('combobox')).toHaveCount(0);

  await completeDialog.getByRole('button', { name: 'Sign' }).click();

  await page.waitForURL(`/sign/${token}/complete`);

  const recipient = await prisma.recipient.findUniqueOrThrow({
    where: {
      id: recipientId,
    },
  });

  expect(recipient).toMatchObject({
    identifierType: 'phone',
    identifierValue: PHONE_NUMBER,
    signingStatus: SigningStatus.SIGNED,
  });

  const recipientUpdatedLogs = await prisma.documentAuditLog.findMany({
    where: {
      envelopeId: envelope.id,
      type: DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
    },
  });

  const identifierChanges = recipientUpdatedLogs
    .map(parseDocumentAuditLogData)
    .flatMap((log) => (log.type === DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED ? log.data.changes : []))
    .filter((change) => change.type === RECIPIENT_DIFF_TYPE.IDENTIFIER);

  expect(identifierChanges).toEqual([{ type: RECIPIENT_DIFF_TYPE.IDENTIFIER, from: '', to: PHONE_NUMBER }]);
});

test('an embed prefills the number of a phone recipient without one from the identifier option', async ({
  page,
  request,
}) => {
  const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
    recipients: [
      {
        identifierType: 'phone',
        identifierValue: '',
        name: 'Phone Signer',
      },
    ],
    fieldsPerRecipient: [[{ type: FieldType.SIGNATURE, page: 1, positionX: 5, positionY: 5, width: 10, height: 5 }]],
  });

  const [{ id: recipientId, token }] = distributeResult.recipients;

  const signatureField = envelope.fields.find((field) => field.type === FieldType.SIGNATURE);

  if (!signatureField) {
    throw new Error('Seeded signature field not found');
  }

  const embedOptions = {
    identifierType: 'phone',
    identifierValue: PHONE_NUMBER,
  };

  const canvas = await openSigningPage(
    page,
    `/embed/sign/${token}#${btoa(encodeURIComponent(JSON.stringify(embedOptions)))}`,
  );

  await setupTypedSignature(page);
  await clickSigningField(canvas, signatureField);
  await expectFieldsRemaining(page, 0);

  await getCompleteButton(page).click();

  const completeDialog = page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: 'Are you sure?' }),
  });

  await expect(completeDialog.getByRole('button', { name: 'Sign' })).toBeVisible();
  await expect(completeDialog.getByRole('textbox', { name: 'Your Phone' })).toHaveCount(0);

  await completeDialog.getByRole('button', { name: 'Sign' }).click();

  await expect
    .poll(() =>
      prisma.recipient.findUniqueOrThrow({
        where: {
          id: recipientId,
        },
      }),
    )
    .toMatchObject({
      identifierType: 'phone',
      identifierValue: PHONE_NUMBER,
      signingStatus: SigningStatus.SIGNED,
    });
});
