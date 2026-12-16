import { describe, expect, it } from 'vitest';

import { readWebhookResponseBody, WEBHOOK_RESPONSE_BODY_MAX_BYTES } from './read-webhook-response-body';

const read = async (response: Response) => await readWebhookResponseBody(response, { timeoutMs: 1000 });

describe('readWebhookResponseBody', () => {
  it('parses a JSON body and keeps any other body as text', async () => {
    expect(await read(new Response('{"received":true}'))).toEqual({ received: true });
    expect(await read(new Response('OK'))).toBe('OK');
    expect(await read(new Response(null))).toBe('');
  });

  it('keeps a body of exactly the limit whole', async () => {
    const body = 'a'.repeat(WEBHOOK_RESPONSE_BODY_MAX_BYTES);

    expect(await read(new Response(body))).toBe(body);
  });

  it('stops reading a body larger than the limit', async () => {
    const result = await read(new Response('a'.repeat(WEBHOOK_RESPONSE_BODY_MAX_BYTES * 4)));

    expect(result).toBe(
      `${'a'.repeat(WEBHOOK_RESPONSE_BODY_MAX_BYTES)}\n\n[Truncated: the response was larger than 64 KB]`,
    );
  });

  it('stops waiting for a body that does not finish in time', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        controller.enqueue(new TextEncoder().encode('partial'));
      },
    });

    const result = await readWebhookResponseBody(new Response(stream), { timeoutMs: 50 });

    expect(result).toBe('partial\n\n[Truncated: the response did not finish within the timeout]');
  });
});
