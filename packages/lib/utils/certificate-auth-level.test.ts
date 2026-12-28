import { describe, expect, it } from 'vitest';

import {
  CERTIFICATE_AUTH_LEVEL_MESSAGES,
  type CertificateAccess2FAValidatedLog,
  type CertificateFieldInsertedLog,
  resolveCertificateAuthLevel,
} from './certificate-auth-level';

const makeFieldInsertedLog = (
  recipientId: number,
  createdAt: string,
  type?: 'ACCOUNT' | 'TWO_FACTOR_AUTH' | 'PASSWORD' | 'PASSKEY' | 'EXPLICIT_NONE',
): CertificateFieldInsertedLog => ({
  createdAt: new Date(createdAt),
  data: {
    recipientId,
    fieldSecurity: type ? { type } : undefined,
  },
});

const makeAccess2FAValidatedLog = (
  recipientId: number,
  method?: 'email' | 'authenticator' | 'external',
): CertificateAccess2FAValidatedLog => ({
  data: {
    recipientId,
    method,
  },
});

describe('resolveCertificateAuthLevel', () => {
  it('falls back to TWO_FACTOR_AUTH access auth when fieldSecurity is EXPLICIT_NONE', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'email')],
    });

    expect(level).toBe('TWO_FACTOR_AUTH');
    expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe('Two-Factor Authentication');
  });

  it('falls back to TWO_FACTOR_AUTH access auth when validated with authenticator', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'authenticator')],
    });

    expect(level).toBe('TWO_FACTOR_AUTH');
    expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe('Two-Factor Authentication');
  });

  it('falls back to EXTERNAL_TWO_FACTOR_AUTH access auth when fieldSecurity is EXPLICIT_NONE and external 2FA was validated', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['EXTERNAL_TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'external')],
    });

    expect(level).toBe('EXTERNAL_TWO_FACTOR_AUTH');
    expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe('External Two-Factor Authentication');
  });

  it('falls back to EMAIL when EXTERNAL_TWO_FACTOR_AUTH is configured without a validated external 2FA log', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['EXTERNAL_TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [],
    });

    expect(level).toBe('EMAIL');
  });

  it('falls back to ACCOUNT_AUTH access auth when fieldSecurity is EXPLICIT_NONE', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['ACCOUNT'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [],
    });

    expect(level).toBe('ACCOUNT_AUTH');
    expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe('Account Authentication');
  });

  it('returns EMAIL when fieldSecurity is EXPLICIT_NONE and no access auth is configured', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: [], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [],
    });

    expect(level).toBe('EMAIL');
    expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe('Email');
  });

  it('inherits document globalAccessAuth when recipient overrides actionAuth with EXPLICIT_NONE', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: { globalAccessAuth: ['TWO_FACTOR_AUTH'], globalActionAuth: ['PASSWORD'] },
      recipientAuth: { accessAuth: [], actionAuth: ['EXPLICIT_NONE'] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'email')],
    });

    expect(level).toBe('TWO_FACTOR_AUTH');
  });

  it('distinguishes email 2FA from external 2FA when both access auth methods are enabled', () => {
    const emailLevel = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH', 'EXTERNAL_TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'email')],
    });

    const externalLevel = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH', 'EXTERNAL_TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE')],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'external')],
    });

    expect(emailLevel).toBe('TWO_FACTOR_AUTH');
    expect(externalLevel).toBe('EXTERNAL_TWO_FACTOR_AUTH');
  });

  it('prefers action re-authentication over access auth when action auth was performed', () => {
    const cases = [
      { type: 'ACCOUNT' as const, expected: 'ACCOUNT_REAUTH', label: 'Account Re-Authentication' },
      { type: 'TWO_FACTOR_AUTH' as const, expected: 'TWO_FACTOR_REAUTH', label: 'Two-Factor Re-Authentication' },
      { type: 'PASSWORD' as const, expected: 'PASSWORD_REAUTH', label: 'Password Re-Authentication' },
      { type: 'PASSKEY' as const, expected: 'PASSKEY_REAUTH', label: 'Passkey Re-Authentication' },
    ];

    for (const testCase of cases) {
      const level = resolveCertificateAuthLevel({
        recipientId: 1,
        documentAuth: null,
        recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH'], actionAuth: [testCase.type] },
        fieldInsertedLogs: [makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', testCase.type)],
        access2FAValidatedLogs: [makeAccess2FAValidatedLog(1, 'external')],
      });

      expect(level).toBe(testCase.expected);
      expect(CERTIFICATE_AUTH_LEVEL_MESSAGES[level].message).toBe(testCase.label);
    }
  });

  it('uses the most recent real action auth log and ignores EXPLICIT_NONE or missing security types', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: null,
      fieldInsertedLogs: [
        makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'ACCOUNT'),
        makeFieldInsertedLog(1, '2026-12-28T10:05:00Z', 'PASSKEY'),
        makeFieldInsertedLog(1, '2026-12-28T10:08:00Z', 'EXPLICIT_NONE'),
        {
          createdAt: new Date('2026-12-28T10:10:00Z'),
          data: { recipientId: 1, fieldSecurity: {} },
        },
        makeFieldInsertedLog(1, '2026-12-28T10:15:00Z'),
      ],
      access2FAValidatedLogs: [],
    });

    expect(level).toBe('PASSKEY_REAUTH');
  });

  it('isolates audit logs to the requested recipient', () => {
    const level = resolveCertificateAuthLevel({
      recipientId: 1,
      documentAuth: null,
      recipientAuth: { accessAuth: ['TWO_FACTOR_AUTH'], actionAuth: [] },
      fieldInsertedLogs: [
        makeFieldInsertedLog(2, '2026-12-28T10:05:00Z', 'PASSWORD'),
        makeFieldInsertedLog(1, '2026-12-28T10:00:00Z', 'EXPLICIT_NONE'),
      ],
      access2FAValidatedLogs: [makeAccess2FAValidatedLog(2, 'external')],
    });

    expect(level).toBe('TWO_FACTOR_AUTH');
  });
});
