import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isValidReturnTo } from './is-valid-return-to';

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_WEBAPP_URL', 'https://app.example.com');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('isValidReturnTo', () => {
  it.each([
    '/organisation/invite/token',
    'https://app.example.com/organisation/invite/token',
  ])('accepts same-origin destinations: %s', (returnTo) => {
    expect(isValidReturnTo(returnTo)).toBe(true);
  });

  it.each([
    'https://external.example.com',
    '//external.example.com',
    'https://app.example.com//external.example.com',
    '/.//external.example.com',
  ])('rejects destinations that leave the app: %s', (returnTo) => {
    expect(isValidReturnTo(returnTo)).toBe(false);
  });
});
