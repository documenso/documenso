import type { Prisma } from '@prisma/client';

import { fetchWithTimeout } from '../../utils/timeout';
import { assertNotPrivateUrl } from './assert-webhook-url';
import { readWebhookResponseBody } from './read-webhook-response-body';

const WEBHOOK_TIMEOUT_MS = 10_000;

export type WebhookCallResult = {
  success: boolean;
  responseCode: number;
  responseBody: Prisma.InputJsonValue | Prisma.JsonNullValueInput;
  responseHeaders: Record<string, string>;
};

export const executeWebhookCall = async (options: {
  url: string;
  body: unknown;
  secret: string | null;
  deliveryId?: string;
}): Promise<WebhookCallResult> => {
  const { url, body, secret, deliveryId } = options;

  try {
    await assertNotPrivateUrl(url);

    const response = await fetchWithTimeout(url, {
      method: 'POST',
      body: JSON.stringify(body),
      redirect: 'manual',
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      headers: {
        'Content-Type': 'application/json',
        'X-Documenso-Secret': secret ?? '',
        ...(deliveryId ? { 'X-Documenso-Delivery-Id': deliveryId } : {}),
      },
    });

    return {
      success: response.ok,
      responseCode: response.status,
      responseBody: await readWebhookResponseBody(response, { timeoutMs: WEBHOOK_TIMEOUT_MS }),
      responseHeaders: Object.fromEntries(response.headers.entries()),
    };
  } catch (err) {
    return {
      success: false,
      responseCode: 0,
      responseBody: err instanceof Error ? err.message : 'Unknown error',
      responseHeaders: {},
    };
  }
};
