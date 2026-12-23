import { AppErrorCode } from '@documenso/lib/errors/app-error';
import { mapSecondaryIdToDocumentId } from '@documenso/lib/utils/envelope';
import { prisma } from '@documenso/prisma';
import { expect, test } from '@playwright/test';
import { SigningStatus } from '@prisma/client';

import { apiSeedPendingDocument } from '../../../fixtures/api-seeds';
import { WEBAPP_ORIGIN_HEADERS } from '../../../fixtures/authentication';

test('a recipient can reject a document only when its current settings allow rejection', async ({ request }) => {
  const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
    meta: {
      allowDocumentRejection: false,
    },
  });
  const [recipient] = distributeResult.recipients;
  const reason = 'Incorrect payment terms';

  const rejectDocument = () =>
    request.post('/api/trpc/recipient.rejectDocumentWithToken', {
      headers: WEBAPP_ORIGIN_HEADERS,
      data: {
        json: {
          token: recipient.token,
          documentId: mapSecondaryIdToDocumentId(envelope.secondaryId),
          reason,
        },
      },
    });

  const getRecipient = () =>
    prisma.recipient.findUniqueOrThrow({
      where: {
        id: recipient.id,
      },
      select: {
        signingStatus: true,
        rejectionReason: true,
      },
    });

  const denied = await rejectDocument();
  expect(denied.status()).toBe(400);
  expect((await denied.json()).error.json.data.code).toBe(AppErrorCode.INVALID_REQUEST);
  expect(await getRecipient()).toMatchObject({
    signingStatus: SigningStatus.NOT_SIGNED,
    rejectionReason: null,
  });

  await prisma.documentMeta.update({
    where: {
      id: envelope.documentMeta.id,
    },
    data: {
      allowDocumentRejection: true,
    },
  });

  const allowed = await rejectDocument();
  expect(allowed.status()).toBe(200);
  expect(await getRecipient()).toMatchObject({
    signingStatus: SigningStatus.REJECTED,
    rejectionReason: reason,
  });
});
