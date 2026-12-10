import { NEXT_PUBLIC_WEBAPP_URL } from '@documenso/lib/constants/app';
import { prisma } from '@documenso/prisma';
import {
  seedCancelledDocument,
  seedCompletedDocument,
  seedDraftDocument,
  seedPendingDocument,
} from '@documenso/prisma/seed/documents';
import { seedUser } from '@documenso/prisma/seed/users';
import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { DocumentStatus, ReadStatus } from '@prisma/client';

import { apiSignin } from '../../fixtures/authentication';

const WEBAPP_BASE_URL = NEXT_PUBLIC_WEBAPP_URL();

const trpcInboxCount = async (page: Page, readStatus: ReadStatus) => {
  const inputParam = encodeURIComponent(JSON.stringify({ json: { readStatus } }));
  const url = `${WEBAPP_BASE_URL}/api/trpc/document.inbox.getCount?input=${inputParam}`;

  const res = await page.context().request.get(url);

  expect(res.ok()).toBeTruthy();

  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
  return ((await res.json()).result.data.json as { count: number }).count;
};

test('should only count unread documents the recipient can still act on', async ({ page }) => {
  const { user: sender, team: senderTeam } = await seedUser();
  const { user: recipient } = await seedUser();

  await seedPendingDocument(sender, senderTeam.id, [recipient]);
  await seedCompletedDocument(sender, senderTeam.id, [recipient]);
  await seedCancelledDocument(sender, senderTeam.id, [recipient]);
  await seedDraftDocument(sender, senderTeam.id, [recipient]);

  await seedPendingDocument(sender, senderTeam.id, [recipient], {
    createDocumentOptions: { status: DocumentStatus.REJECTED },
  });

  await prisma.recipient.updateMany({
    where: {
      identifierValue: recipient.email,
    },
    data: {
      readStatus: ReadStatus.NOT_OPENED,
    },
  });

  await apiSignin({ page, email: recipient.email });

  // Pending and completed only. Draft, rejected and cancelled can never be opened
  // to clear their unread state, so they would pin the badge forever.
  expect(await trpcInboxCount(page, ReadStatus.NOT_OPENED)).toBe(2);
});
