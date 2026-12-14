import type { Prisma } from '@prisma/client';

import { withTimeout } from '../../utils/timeout';

/**
 * Receivers answer a webhook with a status and a short body. Anything longer only bloats the webhook logs,
 * which keep every call with no cleanup, and the memory of the server that reads it.
 */
export const WEBHOOK_RESPONSE_BODY_MAX_BYTES = 64 * 1024;

export type ReadWebhookResponseBodyOptions = {
  /**
   * `fetch` stops timing once the headers arrive, so a receiver that sends the body slowly is cut off here.
   */
  timeoutMs: number;
};

/**
 * Read the response body of a webhook call for the webhook logs.
 *
 * A JSON body is returned parsed. A body that is cut short cannot be parsed, so it is returned as text with a note.
 */
export const readWebhookResponseBody = async (
  response: Response,
  { timeoutMs }: ReadWebhookResponseBodyOptions,
): Promise<Prisma.InputJsonValue> => {
  if (!response.body) {
    return '';
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const deadline = Date.now() + timeoutMs;

  let text = '';
  let byteCount = 0;
  let truncation: 'size' | 'time' | null = null;

  while (!truncation) {
    const result = await withTimeout(reader.read(), Math.max(deadline - Date.now(), 0));

    if (!result) {
      truncation = 'time';
      break;
    }

    if (result.done) {
      break;
    }

    const room = WEBHOOK_RESPONSE_BODY_MAX_BYTES - byteCount;

    if (result.value.byteLength > room) {
      text += decoder.decode(result.value.subarray(0, room), { stream: true });
      truncation = 'size';
      break;
    }

    byteCount += result.value.byteLength;
    text += decoder.decode(result.value, { stream: true });
  }

  text += decoder.decode();

  if (truncation) {
    reader.cancel().catch(() => undefined);
  }

  if (truncation === 'size') {
    return `${text}\n\n[Truncated: the response was larger than ${WEBHOOK_RESPONSE_BODY_MAX_BYTES / 1024} KB]`;
  }

  if (truncation === 'time') {
    return `${text}\n\n[Truncated: the response did not finish within the timeout]`;
  }

  try {
    const json: Prisma.InputJsonValue | null = JSON.parse(text);

    return json ?? text;
  } catch {
    return text;
  }
};
