import { createHmac, randomBytes } from 'node:crypto';

const SECRET_PREFIX = 'whsec_';

export type SignWebhookRequestOptions = {
  secret: string;
  id: string;
  /**
   * The time of this delivery attempt, in seconds since the Unix epoch.
   */
  timestamp: number;
  /**
   * The exact bytes that are sent as the request body.
   */
  body: string;
};

/**
 * Build the Standard Webhooks headers for a request, so receivers can verify it with an existing library.
 *
 * @see https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
 */
export const signWebhookRequest = ({ secret, id, timestamp, body }: SignWebhookRequestOptions) => {
  if (!secret.startsWith(SECRET_PREFIX)) {
    throw new Error('Webhook secret is not a version 2 signing secret');
  }

  const key = Buffer.from(secret.slice(SECRET_PREFIX.length), 'base64');

  const signature = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64');

  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestamp),
    // The value is a space-delimited list, so a second signature can be added during a secret rotation.
    'webhook-signature': `v1,${signature}`,
  };
};

export const generateWebhookSecret = () => `${SECRET_PREFIX}${randomBytes(32).toString('base64')}`;
