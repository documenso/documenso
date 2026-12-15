import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';
import { seedPendingDocumentWithFullFields } from '@documenso/prisma/seed/documents';
import { seedUser } from '@documenso/prisma/seed/users';
import { expect, test } from '@playwright/test';
import { FieldType } from '@prisma/client';

const embedHash = btoa(encodeURIComponent(JSON.stringify({ allowDocumentRejection: true })));

const seedDocument = async (internalVersion: 1 | 2) => {
  const { user, team } = await seedUser();

  return seedPendingDocumentWithFullFields({
    owner: user,
    teamId: team.id,
    recipients: ['embed-signer@test.documenso.com'],
    fields: [FieldType.SIGNATURE],
    updateDocumentOptions: {
      internalVersion,
    },
  });
};

test('multi-sign returns to the list and shows the rejected document', async ({ page }) => {
  const { recipients } = await seedDocument(1);

  await page.goto(`/embed/v1/multisign?token=${recipients[0].token}#${embedHash}`);
  await page.getByRole('button', { name: 'View next document' }).click();
  await page.getByRole('button', { name: 'Reject Document' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Reject Document' }).click();

  await expect(page.getByRole('heading', { name: 'Sign Documents' })).toBeVisible();
  await expect(page.getByText('Rejected', { exact: true })).toBeVisible();
});

for (const layout of ['mobile', 'desktop']) {
  test(`V2 rejection on ${layout} sends the rejection event and stays in the embed`, async ({ page }) => {
    const { document, recipients } = await seedDocument(2);
    const [recipient] = recipients;
    const reason = 'Incorrect payment terms';

    await page.setViewportSize({ width: layout === 'mobile' ? 390 : 1440, height: 844 });
    await page.goto(`/embed/sign/${recipient.token}#${embedHash}`);

    if (layout === 'mobile') {
      await page.getByRole('button', { name: 'Actions', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Reject' }).click();
    } else {
      await page.getByRole('button', { name: 'Reject Document' }).click();
    }

    const dialog = page.getByRole('dialog', { name: 'Reject Document' });
    await dialog.getByRole('textbox').fill(reason);

    const [eventData] = await Promise.all([
      page.evaluate(
        () =>
          new Promise((resolve) => {
            window.addEventListener('message', (event) => {
              if (event.data?.action === 'document-rejected') {
                resolve(event.data.data);
              }
            });
          }),
      ),
      dialog.getByRole('button', { name: 'Reject Document' }).click(),
    ]);

    expect(eventData).toMatchObject({
      token: recipient.token,
      documentId: mapSecondaryIdToDocumentId(document.secondaryId),
      envelopeId: document.id,
      recipientId: recipient.id,
      reason,
    });
    await expect(page.locator('.embed--DocumentRejected')).toBeVisible();
  });
}
