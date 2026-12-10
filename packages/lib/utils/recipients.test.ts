import { RecipientRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { DIRECT_TEMPLATE_RECIPIENT_EMAIL } from '../constants/direct-templates';
import type { TRecipientActionAuthTypes } from '../types/document-auth';
import type { TRecipientIdentifier } from '../types/recipient-identifier';
import {
  assertRecipientIdentifiersAllowed,
  isAssistantLastSigner,
  isRecipientEmailEqual,
  normalizeRecipientIdentifier,
  normalizeRecipientSigningOrders,
  resolveRecipientIdentifier,
  sortRecipientsForSigningOrder,
} from './recipients';

describe('recipient signing order helpers', () => {
  it('sorts CC recipients after ordered active recipients', () => {
    const recipients = [
      { id: 1, role: RecipientRole.CC, signingOrder: 1 },
      { id: 2, role: RecipientRole.SIGNER, signingOrder: 2 },
      { id: 3, role: RecipientRole.APPROVER, signingOrder: 1 },
    ];

    expect(sortRecipientsForSigningOrder(recipients).map((recipient) => recipient.id)).toEqual([3, 2, 1]);
  });

  it('keeps original order when recipients have the same signing order', () => {
    const recipients = [
      { id: 2, role: RecipientRole.SIGNER, signingOrder: 1 },
      { id: 1, role: RecipientRole.APPROVER, signingOrder: 1 },
    ];

    expect(sortRecipientsForSigningOrder(recipients).map((recipient) => recipient.id)).toEqual([2, 1]);
  });

  it('sorts recipients without a signing order after numbered ones, by id', () => {
    const recipients = [
      { id: 3, role: RecipientRole.SIGNER, signingOrder: null },
      { id: 4, role: RecipientRole.CC, signingOrder: null },
      { id: 2, role: RecipientRole.SIGNER, signingOrder: null },
      { id: 5, role: RecipientRole.SIGNER, signingOrder: 9 },
    ];

    expect(sortRecipientsForSigningOrder(recipients).map((recipient) => recipient.id)).toEqual([5, 2, 3, 4]);
  });

  it('treats an unordered assistant as last only when no unordered recipient has a higher id', () => {
    expect(
      isAssistantLastSigner([
        { id: 2, role: RecipientRole.ASSISTANT, signingOrder: null },
        { id: 1, role: RecipientRole.SIGNER, signingOrder: null },
        { id: 3, role: RecipientRole.SIGNER, signingOrder: 1 },
      ]),
    ).toBe(true);

    expect(
      isAssistantLastSigner([
        { id: 1, role: RecipientRole.ASSISTANT, signingOrder: null },
        { id: 2, role: RecipientRole.SIGNER, signingOrder: null },
      ]),
    ).toBe(false);
  });

  it('sorts and normalizes active recipient signing order and removes it from CC recipients', () => {
    const recipients = [
      { id: 1, role: RecipientRole.CC, signingOrder: 1 },
      { id: 2, role: RecipientRole.SIGNER, signingOrder: 4 },
      { id: 3, role: RecipientRole.APPROVER, signingOrder: 2 },
    ];

    expect(normalizeRecipientSigningOrders(sortRecipientsForSigningOrder(recipients))).toEqual([
      { id: 3, role: RecipientRole.APPROVER, signingOrder: 1 },
      { id: 2, role: RecipientRole.SIGNER, signingOrder: 2 },
      { id: 1, role: RecipientRole.CC, signingOrder: undefined },
    ]);
  });

  it('preserves caller order while normalizing signing order', () => {
    const recipients = [
      { id: 2, role: RecipientRole.ASSISTANT, signingOrder: 2 },
      { id: 1, role: RecipientRole.SIGNER, signingOrder: 1 },
      { id: 3, role: RecipientRole.CC, signingOrder: 1 },
    ];

    expect(normalizeRecipientSigningOrders(recipients)).toEqual([
      { id: 2, role: RecipientRole.ASSISTANT, signingOrder: 1 },
      { id: 1, role: RecipientRole.SIGNER, signingOrder: 2 },
      { id: 3, role: RecipientRole.CC, signingOrder: undefined },
    ]);
  });

  it('detects an assistant anywhere in the last signing step (groups)', () => {
    expect(
      isAssistantLastSigner([
        { role: RecipientRole.SIGNER, signingOrder: 1 },
        { role: RecipientRole.ASSISTANT, signingOrder: 2 },
        { role: RecipientRole.SIGNER, signingOrder: 2 },
      ]),
    ).toBe(true);

    expect(
      isAssistantLastSigner([
        { role: RecipientRole.ASSISTANT, signingOrder: 1 },
        { role: RecipientRole.SIGNER, signingOrder: 1 },
        { role: RecipientRole.SIGNER, signingOrder: 2 },
      ]),
    ).toBe(false);
  });

  it('checks whether the last non-CC recipient is an assistant', () => {
    expect(
      isAssistantLastSigner([
        { role: RecipientRole.SIGNER },
        { role: RecipientRole.ASSISTANT },
        { role: RecipientRole.CC },
      ]),
    ).toBe(true);

    expect(
      isAssistantLastSigner([
        { role: RecipientRole.ASSISTANT },
        { role: RecipientRole.SIGNER },
        { role: RecipientRole.CC },
      ]),
    ).toBe(false);
  });
});

type TAssertOptions = Parameters<typeof assertRecipientIdentifiersAllowed>[0];

const PHONE: TRecipientIdentifier = {
  identifierType: 'phone',
  identifierValue: '+61412345678',
};

const EMAIL: TRecipientIdentifier = {
  identifierType: 'email',
  identifierValue: 'signer@documenso.com',
};

const toRecipient = (
  identifier: TRecipientIdentifier,
  {
    role = RecipientRole.SIGNER,
    actionAuth = [],
  }: { role?: RecipientRole; actionAuth?: TRecipientActionAuthTypes[] } = {},
) => ({
  ...identifier,
  role,
  authOptions: {
    accessAuth: [],
    actionAuth,
  },
});

const validate = (options: Partial<TAssertOptions> & Pick<TAssertOptions, 'recipients'>) => () =>
  assertRecipientIdentifiersAllowed({
    internalVersion: 2,
    allowedIdentifierTypes: ['email', 'phone'],
    documentAuthOptions: null,
    ...options,
  });

describe('normalizeRecipientIdentifier', () => {
  it('strips the spaces, dashes and brackets typed in phone numbers', () => {
    expect(normalizeRecipientIdentifier({ identifierType: 'phone', identifierValue: '+61 (412) 345-678' })).toEqual(
      PHONE,
    );
  });

  it('trims and lowercases emails', () => {
    expect(
      normalizeRecipientIdentifier({ identifierType: 'email', identifierValue: '  Signer@Documenso.COM ' }),
    ).toEqual(EMAIL);
  });
});

describe('resolveRecipientIdentifier', () => {
  it('uses the identifier fields and ignores the email when both are provided', () => {
    expect(resolveRecipientIdentifier({ email: EMAIL.identifierValue, ...PHONE })).toEqual(PHONE);
  });

  it('rejects an identifier value sent without its type, even alongside an email', () => {
    expect(() => resolveRecipientIdentifier({ identifierValue: PHONE.identifierValue })).toThrow('identifierType: ');

    expect(() =>
      resolveRecipientIdentifier({ email: EMAIL.identifierValue, identifierValue: PHONE.identifierValue }),
    ).toThrow('identifierType: ');
  });

  it('rejects a recipient with neither an email nor an identifier', () => {
    expect(() => resolveRecipientIdentifier({})).toThrow('A recipient identifier is required');
  });
});

describe('isRecipientEmailEqual', () => {
  it('only matches an email recipient with exactly that email', () => {
    expect(isRecipientEmailEqual(EMAIL, EMAIL.identifierValue)).toBe(true);
    expect(isRecipientEmailEqual(EMAIL, EMAIL.identifierValue.toUpperCase())).toBe(false);
    expect(isRecipientEmailEqual(PHONE, PHONE.identifierValue)).toBe(false);
  });

  it('never matches a blank email, even against a blank email recipient', () => {
    const blankEmailRecipient: TRecipientIdentifier = {
      identifierType: 'email',
      identifierValue: '',
    };

    expect(isRecipientEmailEqual(blankEmailRecipient, '')).toBe(false);
    expect(isRecipientEmailEqual(blankEmailRecipient, undefined)).toBe(false);
  });
});

describe('assertRecipientIdentifiersAllowed', () => {
  it('rejects an identifier type the document does not allow', () => {
    expect(validate({ allowedIdentifierTypes: ['email'], recipients: [toRecipient(PHONE)] })).toThrow(
      'Recipients identified by phone are not allowed on this document',
    );

    expect(validate({ allowedIdentifierTypes: ['phone'], recipients: [toRecipient(EMAIL)] })).toThrow(
      'Recipients identified by email are not allowed on this document',
    );
  });

  it('does not count placeholder emails against a document that only allows phone', () => {
    const placeholders = ['', DIRECT_TEMPLATE_RECIPIENT_EMAIL, 'recipient.1@documenso.com'].map((identifierValue) =>
      toRecipient({ identifierType: 'email', identifierValue }),
    );

    expect(validate({ allowedIdentifierTypes: ['phone'], recipients: placeholders })).not.toThrow();
  });

  it('rejects a phone recipient with the CC role', () => {
    expect(validate({ recipients: [toRecipient(PHONE, { role: RecipientRole.CC })] })).toThrow(
      'Phone recipients can not be CC recipients',
    );
  });

  it('rejects recipient auth anywhere on a document with a phone recipient', () => {
    const error = 'Recipient authentication requires an email';

    expect(
      validate({
        documentAuthOptions: {
          globalAccessAuth: ['ACCOUNT'],
          globalActionAuth: [],
        },
        recipients: [toRecipient(PHONE)],
      }),
    ).toThrow(error);

    expect(validate({ recipients: [toRecipient(PHONE), toRecipient(EMAIL, { actionAuth: ['ACCOUNT'] })] })).toThrow(
      error,
    );

    // EXPLICIT_NONE doesn't let the phone recipient opt out of document-level auth.
    expect(
      validate({
        documentAuthOptions: {
          globalAccessAuth: [],
          globalActionAuth: ['ACCOUNT'],
        },
        recipients: [toRecipient(PHONE, { actionAuth: ['EXPLICIT_NONE'] })],
      }),
    ).toThrow(error);
  });
});
