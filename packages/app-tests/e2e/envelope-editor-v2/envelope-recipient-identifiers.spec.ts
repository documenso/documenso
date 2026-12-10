import { DOCUMENT_AUDIT_LOG_TYPE } from '@documenso/lib/types/document-audit-logs';
import { createDocumentAuthOptions } from '@documenso/lib/utils/document-auth';
import { prisma } from '@documenso/prisma';
import { expect, type Page, test } from '@playwright/test';

import {
  addEnvelopeItemPdf,
  getRecipientEmailInputs,
  openDocumentEnvelopeEditor,
  openEmbeddedEnvelopeEditor,
  persistEmbeddedEnvelope,
  setRecipientEmail,
  setRecipientName,
  type TEnvelopeEditorSurface,
} from '../fixtures/envelope-editor';

const TEST_PHONE_RECIPIENT = {
  invalidInput: '0412 345 678',
  input: '+61 412 345 678',
  value: '+61412345678',
  name: 'Phone Signer',
};

const TEST_EMAIL = 'email-signer@test.documenso.com';

const getRecipientIdentifierModeSelects = (root: Page) => root.getByTestId('signer-identifier-mode-select');

const selectRecipientIdentifierMode = async (root: Page, index: number, mode: 'Email' | 'Phone') => {
  await getRecipientIdentifierModeSelects(root).nth(index).click();
  await root.getByRole('menuitem', { name: mode, exact: true }).click();
};

const runPhoneRecipientFlow = async (surface: TEnvelopeEditorSurface) => {
  if (surface.isEmbedded && !surface.envelopeId) {
    await addEnvelopeItemPdf(surface.root, 'embedded-phone-recipient.pdf');
  }

  await selectRecipientIdentifierMode(surface.root, 0, 'Phone');
  await setRecipientEmail(surface.root, 0, TEST_PHONE_RECIPIENT.input);
  await setRecipientName(surface.root, 0, TEST_PHONE_RECIPIENT.name);
};

const assertPhoneRecipientPersistedInDatabase = async (surface: TEnvelopeEditorSurface) => {
  // Native editors autosave after a debounce, so the row lands shortly after typing stops.
  await expect(async () => {
    const envelope = await prisma.envelope.findFirstOrThrow({
      where: {
        userId: surface.userId,
        teamId: surface.teamId,
        type: surface.envelopeType,
      },
      include: {
        recipients: true,
      },
    });

    expect(
      envelope.recipients.map(({ identifierType, identifierValue, name }) => ({
        identifierType,
        identifierValue,
        name,
      })),
    ).toEqual([
      {
        identifierType: 'phone',
        identifierValue: TEST_PHONE_RECIPIENT.value,
        name: TEST_PHONE_RECIPIENT.name,
      },
    ]);
  }).toPass({ timeout: 15_000 });
};

test.describe('document editor', () => {
  test('saves a phone recipient entered in phone mode', async ({ page }) => {
    const surface = await openDocumentEnvelopeEditor(page);

    // Asserted through aria-invalid: in dev, the message text is a translation id until translations are extracted.
    await selectRecipientIdentifierMode(page, 0, 'Phone');
    await setRecipientEmail(page, 0, TEST_PHONE_RECIPIENT.invalidInput);
    await expect(getRecipientEmailInputs(page).nth(0)).toHaveAttribute('aria-invalid', 'true');

    await runPhoneRecipientFlow(surface);
    await expect(getRecipientEmailInputs(page).nth(0)).toHaveAttribute('aria-invalid', 'false');
    await assertPhoneRecipientPersistedInDatabase(surface);
  });

  test('saves a phone recipient without a number and reloads it in phone mode', async ({ page }) => {
    const surface = await openDocumentEnvelopeEditor(page);

    await selectRecipientIdentifierMode(page, 0, 'Phone');
    await setRecipientName(page, 0, TEST_PHONE_RECIPIENT.name);

    await expect(async () => {
      const recipients = await prisma.recipient.findMany({
        where: {
          envelopeId: surface.envelopeId,
        },
      });

      expect(
        recipients.map(({ identifierType, identifierValue, name }) => ({ identifierType, identifierValue, name })),
      ).toEqual([{ identifierType: 'phone', identifierValue: '', name: TEST_PHONE_RECIPIENT.name }]);
    }).toPass({ timeout: 15_000 });

    await page.reload();

    await expect(getRecipientEmailInputs(page).nth(0)).toHaveValue('');
    await expect(getRecipientIdentifierModeSelects(page).nth(0)).toHaveText('Phone');
  });

  test('never saves a phone recipient while the document uses recipient authentication', async ({ page }) => {
    const { envelopeId } = await openDocumentEnvelopeEditor(page);

    if (!envelopeId) {
      throw new Error('Document editor surface has no envelope');
    }

    await prisma.envelope.update({
      where: {
        id: envelopeId,
      },
      data: {
        authOptions: createDocumentAuthOptions({
          globalAccessAuth: ['ACCOUNT'],
          globalActionAuth: [],
        }),
      },
    });

    await page.reload();

    await selectRecipientIdentifierMode(page, 0, 'Phone');
    await setRecipientEmail(page, 0, TEST_PHONE_RECIPIENT.input);
    await setRecipientName(page, 0, TEST_PHONE_RECIPIENT.name);

    const authConflictMessage = page.getByText('Recipient authentication needs an email.');

    await expect(authConflictMessage).toBeVisible();

    // Switching the row to an email resolves the conflict, so the row can save from here on.
    await selectRecipientIdentifierMode(page, 0, 'Email');
    await setRecipientEmail(page, 0, TEST_EMAIL);
    await expect(authConflictMessage).toHaveCount(0);

    await expect(async () => {
      const recipients = await prisma.recipient.findMany({
        where: {
          envelopeId,
        },
      });

      expect(recipients.map(({ identifierType, identifierValue }) => ({ identifierType, identifierValue }))).toEqual([
        { identifierType: 'email', identifierValue: TEST_EMAIL },
      ]);
    }).toPass({ timeout: 15_000 });

    // Every recipient save is audited, so a phone saved earlier and then replaced would still show up here.
    const recipientAuditLogs = await prisma.documentAuditLog.findMany({
      where: {
        envelopeId,
        type: {
          in: [
            DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_CREATED,
            DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_UPDATED,
            DOCUMENT_AUDIT_LOG_TYPE.RECIPIENT_DELETED,
          ],
        },
      },
    });

    expect(recipientAuditLogs.length).toBeGreaterThan(0);
    expect(JSON.stringify(recipientAuditLogs.map(({ data }) => data))).not.toContain(TEST_PHONE_RECIPIENT.value);
  });
});

test.describe('embedded create', () => {
  test('saves a phone recipient entered in phone mode', async ({ page }) => {
    const surface = await openEmbeddedEnvelopeEditor(page, {
      envelopeType: 'DOCUMENT',
      tokenNamePrefix: 'e2e-embed-phone-recipient',
    });

    await runPhoneRecipientFlow(surface);
    await persistEmbeddedEnvelope(surface);
    await assertPhoneRecipientPersistedInDatabase(surface);
  });
});

test.describe('embedded edit', () => {
  test('saves a phone recipient entered in phone mode', async ({ page }) => {
    const surface = await openEmbeddedEnvelopeEditor(page, {
      envelopeType: 'TEMPLATE',
      mode: 'edit',
      tokenNamePrefix: 'e2e-embed-phone-recipient',
    });

    await runPhoneRecipientFlow(surface);
    await persistEmbeddedEnvelope(surface);
    await assertPhoneRecipientPersistedInDatabase(surface);
  });
});
