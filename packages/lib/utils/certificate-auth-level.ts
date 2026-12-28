import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import type { Envelope, Recipient } from '@prisma/client';
import { prop, sortBy } from 'remeda';
import { match } from 'ts-pattern';

import type { TRecipientActionAuthTypes } from '../types/document-auth';
import { extractDocumentAuthMethods } from './document-auth';

export type CertificateAuthLevel =
  | 'ACCOUNT_REAUTH'
  | 'TWO_FACTOR_REAUTH'
  | 'PASSWORD_REAUTH'
  | 'PASSKEY_REAUTH'
  | 'ACCOUNT_AUTH'
  | 'TWO_FACTOR_AUTH'
  | 'EXTERNAL_TWO_FACTOR_AUTH'
  | 'EMAIL';

export const CERTIFICATE_AUTH_LEVEL_MESSAGES = {
  ACCOUNT_REAUTH: msg`Account Re-Authentication`,
  TWO_FACTOR_REAUTH: msg`Two-Factor Re-Authentication`,
  PASSWORD_REAUTH: msg`Password Re-Authentication`,
  PASSKEY_REAUTH: msg`Passkey Re-Authentication`,
  ACCOUNT_AUTH: msg`Account Authentication`,
  TWO_FACTOR_AUTH: msg`Two-Factor Authentication`,
  EXTERNAL_TWO_FACTOR_AUTH: msg`External Two-Factor Authentication`,
  EMAIL: msg`Email`,
} satisfies Record<CertificateAuthLevel, MessageDescriptor>;

export type CertificateFieldInsertedLog = {
  createdAt: Date;
  data: {
    recipientId: number;
    fieldSecurity?: {
      type?: TRecipientActionAuthTypes;
    };
  };
};

export type CertificateAccess2FAValidatedLog = {
  data: {
    recipientId: number;
    method?: 'email' | 'authenticator' | 'external';
  };
};

export type ResolveCertificateAuthLevelOptions = {
  recipientId: number;
  documentAuth: Envelope['authOptions'];
  recipientAuth?: Recipient['authOptions'];
  fieldInsertedLogs: readonly CertificateFieldInsertedLog[];
  access2FAValidatedLogs: readonly CertificateAccess2FAValidatedLog[];
};

const mapActionAuthToLevel = (actionAuthMethod: TRecipientActionAuthTypes | undefined): CertificateAuthLevel | null => {
  return match(actionAuthMethod)
    .with('ACCOUNT', () => 'ACCOUNT_REAUTH' as const)
    .with('TWO_FACTOR_AUTH', () => 'TWO_FACTOR_REAUTH' as const)
    .with('PASSWORD', () => 'PASSWORD_REAUTH' as const)
    .with('PASSKEY', () => 'PASSKEY_REAUTH' as const)
    .with('EXPLICIT_NONE', undefined, () => null)
    .exhaustive();
};

export const resolveCertificateAuthLevel = ({
  recipientId,
  documentAuth,
  recipientAuth,
  fieldInsertedLogs,
  access2FAValidatedLogs,
}: ResolveCertificateAuthLevelOptions): CertificateAuthLevel => {
  const recipientFieldLogsNewestFirst = sortBy(
    fieldInsertedLogs.filter((log) => log.data.recipientId === recipientId && log.data.fieldSecurity?.type),
    [prop('createdAt'), 'desc'],
  );

  for (const log of recipientFieldLogsNewestFirst) {
    const actionAuthLevel = mapActionAuthToLevel(log.data.fieldSecurity?.type);

    if (actionAuthLevel) {
      return actionAuthLevel;
    }
  }

  const extractedAuthMethods = extractDocumentAuthMethods({
    documentAuth,
    recipientAuth,
  });

  // The recipient chooses the 2FA method at completion, so only the audit log knows whether it was external.
  const usedExternal2FA = access2FAValidatedLogs.some(
    (log) => log.data.recipientId === recipientId && log.data.method === 'external',
  );

  const accessAuthMethod = usedExternal2FA
    ? 'EXTERNAL_TWO_FACTOR_AUTH'
    : extractedAuthMethods.derivedRecipientAccessAuth.find((method) => method !== 'EXTERNAL_TWO_FACTOR_AUTH');

  return match(accessAuthMethod)
    .with('ACCOUNT', () => 'ACCOUNT_AUTH' as const)
    .with('TWO_FACTOR_AUTH', () => 'TWO_FACTOR_AUTH' as const)
    .with('EXTERNAL_TWO_FACTOR_AUTH', () => 'EXTERNAL_TWO_FACTOR_AUTH' as const)
    .with(undefined, () => 'EMAIL' as const)
    .exhaustive();
};
