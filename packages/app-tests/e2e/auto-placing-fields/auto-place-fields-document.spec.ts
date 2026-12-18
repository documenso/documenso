import path from 'node:path';
import { prisma } from '@documenso/prisma';
import { RecipientRole } from '@documenso/prisma/client';
import { seedUser } from '@documenso/prisma/seed/users';
import { PDF, StandardFonts } from '@libpdf/core';
import { expect, type Page, test } from '@playwright/test';

import { apiDistributeEnvelope, apiGetEnvelope, apiSeedDraftDocument, apiSeedTemplate } from '../fixtures/api-seeds';
import { apiSignin } from '../fixtures/authentication';
import {
  clickEnvelopeEditorStep,
  getEnvelopeItemDropzoneInput,
  getEnvelopeItemReplaceButtons,
} from '../fixtures/envelope-editor';
import {
  clickSigningField,
  completeSigning,
  expectFieldsInDatabase,
  expectFieldsRemaining,
  getCompleteButton,
  openSigningPage,
  setupTypedSignature,
} from '../fixtures/envelope-signing';
import {
  getKonvaElementCountForPage,
  getKonvaNodeClientRectForPage,
  isKonvaNodeVisibleForPage,
} from '../fixtures/konva';

const FIXTURES_DIR = path.join(__dirname, '../../../assets/fixtures/auto-placement');

const SINGLE_PLACEHOLDER_PDF_PATH = path.join(FIXTURES_DIR, 'project-proposal-single-recipient.pdf');

const MULTIPLE_PLACEHOLDER_PDF_PATH = path.join(FIXTURES_DIR, 'project-proposal-multiple-fields-and-recipients.pdf');

const NO_RECIPIENT_PDF_PATH = path.join(FIXTURES_DIR, 'no-recipient-placeholders.pdf');

const INVALID_FIELD_TYPE_PDF_PATH = path.join(FIXTURES_DIR, 'invalid-field-type.pdf');

const FIELD_TYPE_ONLY_PDF_PATH = path.join(FIXTURES_DIR, 'field-type-only.pdf');

const createPlaceholderPdf = async (placeholders: string[]) => {
  const pdf = PDF.create();
  const page = pdf.addPage({ size: 'letter' });

  placeholders.forEach((text, index) => {
    page.drawText(text, { x: 40, y: 730 - index * 75, font: StandardFonts.Helvetica, size: 10 });
  });

  return Buffer.from(await pdf.save());
};

test('only valid PDF selections reach signing and the exact checkbox count is enforced', async ({ request, page }) => {
  const data = await createPlaceholderPdf([
    '{{signature, r1}}',
    '{{checkbox, r1, options=A|B, validationRule=exactly, validationLength=3}}',
    '{{radio, r1, options=Card|Cash, selected=Cash, direction=horizontal}}',
    '{{checkbox, r1, options=A|B, validationRule=exactly, validationLength=abc}}',
    '{{checkbox, r1, options=A|B, validationRule=exactly, validationLength=2, required=true}}',
    '{{radio, r1, options=A|B, direction=diagonal}}',
    '{{checkbox, r2147483648, options=A|B}}',
    String.raw`{{dropdown, r1, options=Legal\, Compliance|Sales, defaultValue=Legal\, Compliance, readOnly=true}}`,
  ]);
  const { envelope, token } = await apiSeedDraftDocument(request, {
    recipients: [{ email: 'selection@test.documenso.com', name: 'Selection Signer' }],
    pdfFile: { name: 'selections.pdf', data },
  });

  const fields = envelope.fields.sort((a, b) => a.type.localeCompare(b.type));
  expect(fields.map((field) => field.type)).toEqual(['CHECKBOX', 'DROPDOWN', 'RADIO', 'SIGNATURE']);
  const [checkbox, dropdown, radio, signature] = fields;
  expect(checkbox.fieldMeta).toMatchObject({ validationRule: 'Select exactly', validationLength: 2, required: true });

  const { recipients } = await apiDistributeEnvelope(request, token, envelope.id);
  const canvas = await openSigningPage(page, `/sign/${recipients[0].token}`);
  await expectFieldsInDatabase([
    { fieldId: radio.id, inserted: true, customText: '1' },
    { fieldId: dropdown.id, inserted: true, customText: 'Legal, Compliance' },
  ]);
  expect(await isKonvaNodeVisibleForPage(page, 1, '#radio-dot-1')).toBe(true);

  await setupTypedSignature(page, 'Selection Signer');
  await clickSigningField(canvas, signature);
  await expectFieldsInDatabase([{ fieldId: signature.id, inserted: true }]);

  const first = await getKonvaNodeClientRectForPage(page, 1, '#checkbox-square-0');
  const second = await getKonvaNodeClientRectForPage(page, 1, '#checkbox-square-1');
  expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
  await canvas.click({ position: { x: first.x + first.width / 2, y: first.y + first.height / 2 } });
  await expectFieldsInDatabase([{ fieldId: checkbox.id, inserted: true, customText: '[0]' }]);
  await expectFieldsRemaining(page, 1);
  await expect(getCompleteButton(page)).toHaveCount(0);

  await canvas.click({ position: { x: second.x + second.width / 2, y: second.y + second.height / 2 } });
  await expectFieldsInDatabase([{ fieldId: checkbox.id, inserted: true, customText: '[0,1]' }]);
  await completeSigning(page);
  await expect(page.getByText('Document Signed')).toBeVisible();
  await expect.poll(async () => (await apiGetEnvelope(request, token, envelope.id)).status).toBe('COMPLETED');
});

test('template selections reach the editor on creation, PDF replacement and additional uploads', async ({
  request,
  page,
}) => {
  const { envelope, team, user, token } = await apiSeedTemplate(request, {
    pdfFile: {
      name: 'first.pdf',
      data: await createPlaceholderPdf(['{{checkbox, r2, options=A|B, checked=B, readOnly=true}}']),
    },
  });
  const [recipient] = envelope.recipients;
  expect(recipient.email).toBe('recipient.2@documenso.com');
  expect(envelope.fields).toMatchObject([
    { recipientId: recipient.id, type: 'CHECKBOX', fieldMeta: { values: [{ checked: false }, { checked: true }] } },
  ]);
  await apiSignin({
    page,
    email: user.email,
    redirectPath: `/t/${team.url}/templates/${envelope.id}/edit`,
  });

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    getEnvelopeItemReplaceButtons(page).first().click(),
  ]);
  const replacement = page.waitForResponse((response) => response.url().includes('envelope.item.replacePdf'));
  await chooser.setFiles({
    name: 'replacement.pdf',
    mimeType: 'application/pdf',
    buffer: await createPlaceholderPdf(['Agreement', '{{dropdown, r1, options=A|B, default=B}}']),
  });
  expect((await replacement).ok()).toBe(true);

  const upload = page.waitForResponse((response) => response.url().includes('envelope.item.createMany'));
  await getEnvelopeItemDropzoneInput(page).setInputFiles({
    name: 'additional.pdf',
    mimeType: 'application/pdf',
    buffer: await createPlaceholderPdf(['{{radio, r1, options=Yes|No, selected=Yes}}']),
  });
  expect((await upload).ok()).toBe(true);

  const updated = await apiGetEnvelope(request, token, envelope.id);
  const additional = updated.envelopeItems.find((item) => item.title === 'additional.pdf');
  expect(updated.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        type: 'DROPDOWN',
        recipientId: recipient.id,
        envelopeItemId: envelope.envelopeItems[0].id,
      }),
      expect.objectContaining({ type: 'RADIO', recipientId: recipient.id, envelopeItemId: additional?.id }),
    ]),
  );
  await clickEnvelopeEditorStep(page, 'addFields');
  await expect.poll(() => getKonvaElementCountForPage(page, 1, '.dropdown-selected-text'), { timeout: 15_000 }).toBe(1);
  // Reload because envelope.item.createMany does not return auto-placed fields to the editor.
  await page.reload();
  await page.getByTitle('additional.pdf').click();
  await expect.poll(() => getKonvaElementCountForPage(page, 1, '.radio-circle'), { timeout: 15_000 }).toBe(2);
});

const setTeamDefaultRecipients = async (
  teamId: number,
  defaultRecipients: Array<{ email: string; name: string; role: RecipientRole }>,
) => {
  const teamSettings = await prisma.teamGlobalSettings.findFirstOrThrow({
    where: {
      team: {
        id: teamId,
      },
    },
  });

  await prisma.teamGlobalSettings.update({
    where: {
      id: teamSettings.id,
    },
    data: {
      defaultRecipients,
    },
  });
};

const setupUserAndSignIn = async (page: Page) => {
  const { user, team } = await seedUser();

  await apiSignin({
    page,
    email: user.email,
    redirectPath: `/t/${team.url}/documents`,
  });

  return { user, team };
};

const uploadPdf = async (page: Page, team: { url: string }, pdfPath: string) => {
  const [fileChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page
      .locator('input[type=file]')
      .nth(1)
      .evaluate((e) => {
        if (e instanceof HTMLInputElement) {
          e.click();
        }
      }),
  ]);

  await fileChooser.setFiles(pdfPath);

  // Wait for redirect to v2 envelope editor.
  await page.waitForURL(new RegExp(`/t/${team.url}/documents/envelope_.*`));

  // Extract envelope ID from URL.
  const urlParts = page.url().split('/');
  const envelopeId = urlParts.find((part) => part.startsWith('envelope_'));

  if (!envelopeId) {
    throw new Error('Could not extract envelope ID from URL');
  }

  return envelopeId;
};

test.describe('PDF Placeholders with single recipient', () => {
  test('[AUTO_PLACING_FIELDS]: should create placeholder recipients even with default recipients', async ({ page }) => {
    const { user, team } = await seedUser();

    await setTeamDefaultRecipients(team.id, [
      {
        email: user.email,
        name: user.name || user.email,
        role: RecipientRole.CC,
      },
    ]);

    await apiSignin({
      page,
      email: user.email,
      redirectPath: `/t/${team.url}/documents`,
    });

    const envelopeId = await uploadPdf(page, team, SINGLE_PLACEHOLDER_PDF_PATH);

    await expect(async () => {
      const recipients = await prisma.recipient.findMany({
        where: { envelopeId },
      });

      const placeholderRecipient = recipients.find((recipient) => recipient.email === 'recipient.1@documenso.com');

      const defaultRecipient = recipients.find((recipient) => recipient.email === user.email);

      expect(placeholderRecipient).toBeDefined();
      expect(defaultRecipient).toBeDefined();

      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      expect(fields.length).toBeGreaterThan(0);
      expect(fields.every((field) => field.recipientId === placeholderRecipient!.id)).toBe(true);
    }).toPass();
  });

  test('[AUTO_PLACING_FIELDS]: should automatically create recipients from PDF placeholders', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    await uploadPdf(page, team, SINGLE_PLACEHOLDER_PDF_PATH);

    // V2 editor shows recipients on the upload page under "Recipients" heading.
    await expect(page.getByRole('heading', { name: 'Recipients' })).toBeVisible();
    await expect(page.getByTestId('signer-email-input').first()).toHaveValue('recipient.1@documenso.com');
    await expect(page.getByLabel('Name').first()).toHaveValue('Recipient 1');
  });

  test('[AUTO_PLACING_FIELDS]: should automatically place fields from PDF placeholders', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, SINGLE_PLACEHOLDER_PDF_PATH);

    // V2 editor renders fields on a Konva canvas, so we verify via the database.
    await expect(async () => {
      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      const fieldTypes = fields.map((f) => f.type).sort();
      expect(fieldTypes).toEqual(['EMAIL', 'NAME', 'SIGNATURE', 'TEXT'].sort());
    }).toPass();
  });

  test('[AUTO_PLACING_FIELDS]: should automatically configure fields from PDF placeholders', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, SINGLE_PLACEHOLDER_PDF_PATH);

    // Verify field metadata was correctly parsed from the placeholder.
    await expect(async () => {
      const textField = await prisma.field.findFirst({
        where: { envelopeId, type: 'TEXT' },
      });

      expect(textField).toBeDefined();
      expect(textField!.fieldMeta).toBeDefined();

      const meta = textField!.fieldMeta as Record<string, unknown>;
      expect(meta.required).toBe(true);
      expect(meta.textAlign).toBe('right');
    }).toPass();
  });
});

test.describe('PDF Placeholders with multiple recipients', () => {
  test('[AUTO_PLACING_FIELDS]: should automatically create recipients from PDF placeholders', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, MULTIPLE_PLACEHOLDER_PDF_PATH);

    // V2 editor shows recipients on the upload page.
    await expect(page.getByRole('heading', { name: 'Recipients' })).toBeVisible();

    await expect(page.getByTestId('signer-email-input').first()).toHaveValue('recipient.1@documenso.com');

    await expect(page.getByTestId('signer-email-input').nth(1)).toHaveValue('recipient.2@documenso.com');

    await expect(page.getByTestId('signer-email-input').nth(2)).toHaveValue('recipient.3@documenso.com');

    // Verify recipients via the database for name validation since the v2 editor
    // only shows the "Name" label on the first recipient row.
    await expect(async () => {
      const recipients = await prisma.recipient.findMany({
        where: { envelopeId },
        orderBy: { signingOrder: 'asc' },
      });

      expect(recipients).toHaveLength(3);
      expect(recipients[0].name).toBe('Recipient 1');
      expect(recipients[1].name).toBe('Recipient 2');
      expect(recipients[2].name).toBe('Recipient 3');
    }).toPass();
  });

  test('[AUTO_PLACING_FIELDS]: should automatically create fields from PDF placeholders', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, MULTIPLE_PLACEHOLDER_PDF_PATH);

    // V2 editor renders fields on a Konva canvas, so we verify via the database.
    await expect(async () => {
      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      const fieldTypes = fields.map((f) => f.type).sort();
      expect(fieldTypes).toEqual(
        ['SIGNATURE', 'SIGNATURE', 'SIGNATURE', 'EMAIL', 'EMAIL', 'NAME', 'TEXT', 'NUMBER'].sort(),
      );
    }).toPass();
  });
});

test.describe('PDF Placeholders without recipient identifier', () => {
  test('[AUTO_PLACING_FIELDS]: should skip placeholders without a recipient identifier', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, NO_RECIPIENT_PDF_PATH);

    // Placeholders like {{signature}}, {{name}}, {{email}} have no recipient
    // identifier and should be skipped entirely. No fields or auto-created
    // recipients should exist.
    await expect(async () => {
      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      expect(fields).toHaveLength(0);
    }).toPass();
  });

  test('[AUTO_PLACING_FIELDS]: should skip a bare field type placeholder', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, FIELD_TYPE_ONLY_PDF_PATH);

    await expect(async () => {
      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      expect(fields).toHaveLength(0);
    }).toPass();
  });
});

test.describe('PDF Placeholders with invalid field types', () => {
  test('[AUTO_PLACING_FIELDS]: should skip invalid field types and process valid ones', async ({ page }) => {
    const { team } = await setupUserAndSignIn(page);
    const envelopeId = await uploadPdf(page, team, INVALID_FIELD_TYPE_PDF_PATH);

    // Only the valid placeholders (signature,r1 and email,r2) should create fields.
    // The invalid ones (bogus,r1 and foobar,r2) should be skipped.
    await expect(async () => {
      const fields = await prisma.field.findMany({
        where: { envelopeId },
      });

      const fieldTypes = fields.map((f) => f.type).sort();
      expect(fieldTypes).toEqual(['EMAIL', 'SIGNATURE'].sort());
    }).toPass();

    // Both valid recipients should still be created.
    await expect(async () => {
      const recipients = await prisma.recipient.findMany({
        where: { envelopeId },
        orderBy: { signingOrder: 'asc' },
      });

      expect(recipients).toHaveLength(2);
    }).toPass();
  });
});
