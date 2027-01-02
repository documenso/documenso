import { type APIRequestContext, expect } from '@playwright/test';

type DeliveredConfirmationEmail = {
  id: string;
  url: URL;
};

type InbucketMessageSummary = {
  id: string;
};

type InbucketMessage = {
  body: {
    html: string;
  };
};

type FindConfirmationEmailOptions = {
  request: APIRequestContext;
  email: string;
  excludedMessageIds?: string[];
};

// Inbucket is the mail server in both the development and testing compose files.
const INBUCKET_URL = 'http://localhost:9000';

const getMailboxUrl = (email: string) => `${INBUCKET_URL}/api/v1/mailbox/${encodeURIComponent(email.split('@')[0])}`;

const findConfirmationEmail = async ({
  request,
  email,
  excludedMessageIds = [],
}: FindConfirmationEmailOptions): Promise<DeliveredConfirmationEmail | undefined> => {
  const mailboxUrl = getMailboxUrl(email);

  const listResponse = await request.get(mailboxUrl);
  expect(listResponse.ok(), `Unable to read the Inbucket mailbox at ${INBUCKET_URL}`).toBe(true);

  const summaries: InbucketMessageSummary[] = await listResponse.json();

  const confirmations = await Promise.all(
    summaries
      .filter((summary) => !excludedMessageIds.includes(summary.id))
      .map(async (summary) => {
        const messageResponse = await request.get(`${mailboxUrl}/${encodeURIComponent(summary.id)}`);
        expect(messageResponse.ok()).toBe(true);

        const message: InbucketMessage = await messageResponse.json();
        const href = message.body.html.match(/href="([^"]+\/verify-email\/[^"]+)"/)?.[1];

        return href ? { id: summary.id, url: new URL(href.replaceAll('&amp;', '&')) } : undefined;
      }),
  );

  return confirmations.find((confirmation) => confirmation !== undefined);
};

/**
 * Wait for a confirmation email to be delivered to `email` and return its
 * verification link. Pass previously returned IDs in `excludedMessageIds` to
 * wait for a *new* email rather than matching an earlier one again.
 */
export const waitForConfirmationEmail = async ({
  request,
  email,
  excludedMessageIds = [],
}: FindConfirmationEmailOptions): Promise<DeliveredConfirmationEmail> => {
  await expect
    .poll(async () => (await findConfirmationEmail({ request, email, excludedMessageIds })) !== undefined, {
      message: `Waiting for a delivered confirmation email for ${email}`,
      timeout: 30_000,
    })
    .toBe(true);

  const confirmation = await findConfirmationEmail({ request, email, excludedMessageIds });

  if (!confirmation) {
    throw new Error(`Confirmation email for ${email} disappeared between polling and reading it`);
  }

  return confirmation;
};
