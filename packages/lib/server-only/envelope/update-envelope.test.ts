import { DocumentStatus, EnvelopeType } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { SignatureLevel } from '../../types/signature-level';

const { findFirstMock } = vi.hoisted(() => ({
  findFirstMock: vi.fn(),
}));

vi.mock('@documenso/prisma', () => ({
  prisma: {
    envelope: {
      findFirst: findFirstMock,
    },
  },
}));

vi.mock('./get-envelope-by-id', () => ({
  getEnvelopeWhereInput: vi.fn().mockResolvedValue({
    envelopeWhereInput: { id: 'env_1' },
    team: { currentTeamRole: 'ADMIN' },
  }),
}));

import { updateEnvelope } from './update-envelope';

describe('updateEnvelope', () => {
  it('fast-fails with ENVELOPE_COMPLETED before downstream checks without unhandledRejection', async () => {
    findFirstMock.mockResolvedValueOnce({
      id: 'env_1',
      type: EnvelopeType.DOCUMENT,
      signatureLevel: SignatureLevel.AES,
      status: DocumentStatus.COMPLETED,
      userId: 1,
      authOptions: null,
      documentMeta: null,
      team: {
        organisationId: 1,
        organisation: {
          organisationClaim: {
            flags: {},
          },
        },
      },
    });

    const unhandledRejections: unknown[] = [];
    const onUnhandledRejection = (reason: unknown) => {
      unhandledRejections.push(reason);
    };

    process.on('unhandledRejection', onUnhandledRejection);

    try {
      let caughtError: unknown;

      try {
        await updateEnvelope({
          userId: 1,
          teamId: 1,
          id: { type: 'envelopeId', id: 'env_1' },
          data: {
            publicTitle: 'Should not reach template-field check',
          },
          requestMetadata: {},
        });
      } catch (error) {
        caughtError = error;
      }

      // Let microtasks flush so any unawaited Promise rejection is observed.
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(caughtError).toBeInstanceOf(AppError);
      expect((caughtError as AppError).code).toBe(AppErrorCode.ENVELOPE_COMPLETED);
      expect(unhandledRejections).toHaveLength(0);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });
});
