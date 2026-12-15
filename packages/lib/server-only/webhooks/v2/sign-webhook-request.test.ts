import { describe, expect, it } from 'vitest';

import { generateWebhookSecret, signWebhookRequest } from './sign-webhook-request';

describe('signWebhookRequest', () => {
  // The reference vector from the Standard Webhooks libraries.
  const vector = {
    secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
    id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
    timestamp: 1614265330,
    body: '{"test": 2432232314}',
  };

  it('produces the signature that Standard Webhooks libraries expect', () => {
    expect(signWebhookRequest(vector)).toEqual({
      'webhook-id': 'msg_p5jXN8AQM9LWM0D4loKWxJek',
      'webhook-timestamp': '1614265330',
      'webhook-signature': 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
    });
  });

  it('signs the ID, the timestamp and the body', () => {
    const { 'webhook-signature': signature } = signWebhookRequest(vector);

    const changed = [
      { ...vector, id: 'msg_other' },
      { ...vector, timestamp: vector.timestamp + 1 },
      { ...vector, body: '{"test": 2432232315}' },
      { ...vector, secret: generateWebhookSecret() },
    ];

    for (const options of changed) {
      expect(signWebhookRequest(options)['webhook-signature']).not.toBe(signature);
    }
  });

  it('refuses a secret that is not a version 2 signing secret', () => {
    expect(() => signWebhookRequest({ ...vector, secret: 'my-v1-secret' })).toThrow();
  });
});
