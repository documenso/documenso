import { createHmac, randomBytes } from 'node:crypto';
import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WEBHOOK_VERSION } from '@documenso/lib/types/webhook-v2';
import { prisma } from '@documenso/prisma';
import { expect } from '@playwright/test';

const RECEIVER_HOST = '127.0.0.1';

/**
 * The server under test refuses loopback webhook URLs unless the host is in its SSRF bypass list.
 * Skip a test that needs a delivery when the list does not hold the receiver host.
 */
export const canDeliverToWebhookReceiver = (process.env.NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS ?? '')
  .split(',')
  .map((host) => host.trim())
  .includes(RECEIVER_HOST);

export type ReceivedWebhookRequest = {
  path: string;
  headers: IncomingHttpHeaders;
  body: string;
};

type ReceiverResponse = {
  status: number;
  headers?: OutgoingHttpHeaders;
  body?: string;
};

/**
 * Starts an HTTP server that plays the endpoint of an integrator and records every request.
 */
export const startWebhookReceiver = async () => {
  const requests: ReceivedWebhookRequest[] = [];

  let response: ReceiverResponse = { status: 200 };

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];

    req.on('data', (chunk: Buffer) => chunks.push(chunk));

    req.on('end', () => {
      requests.push({
        path: req.url ?? '',
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });

      res.writeHead(response.status, response.headers).end(response.body);
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, RECEIVER_HOST, resolve);
  });

  const { port } = server.address() as AddressInfo;
  const origin = `http://${RECEIVER_HOST}:${port}`;

  return {
    origin,
    url: `${origin}/hook`,
    requests,
    respondWith: (nextResponse: ReceiverResponse) => {
      response = nextResponse;
    },
    close: async () => {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    },
  };
};

export const seedWebhookV2 = async ({
  webhookUrl,
  events,
  userId,
  teamId,
  enabled = true,
}: {
  webhookUrl: string;
  events: string[];
  userId: number;
  teamId: number;
  enabled?: boolean;
}) =>
  await prisma.webhook.create({
    data: {
      webhookUrl,
      version: WEBHOOK_VERSION.V2,
      events,
      secret: `whsec_${randomBytes(32).toString('base64')}`,
      enabled,
      userId,
      teamId,
    },
  });

/**
 * Checks the signature as a receiver would, with the algorithm from the Standard Webhooks spec.
 */
export const expectValidWebhookSignature = ({ headers, body }: ReceivedWebhookRequest, secret: string) => {
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');

  const signature = createHmac('sha256', key)
    .update(`${headers['webhook-id']}.${headers['webhook-timestamp']}.${body}`)
    .digest('base64');

  expect(headers['webhook-signature']).toBe(`v1,${signature}`);
};
