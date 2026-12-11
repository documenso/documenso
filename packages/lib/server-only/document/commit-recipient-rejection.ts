import type { Prisma } from '@prisma/client';
import { DocumentStatus, SigningStatus } from '@prisma/client';

import { AppError, AppErrorCode } from '../../errors/app-error';
import { lockEnvelope } from '../envelope/lock-envelope';

type CommitRecipientRejectionOptions = {
  envelopeId: string;
  recipientId: number;
  reason: string;
};

/**
 * Locks the envelope row, verifies it is still pending and the recipient has
 * not acted, and moves both to REJECTED. Marking the envelope here rather than
 * in the seal job locks other recipients out as soon as the transaction commits.
 *
 * Must be the first statement of the caller's transaction so `lockEnvelope`
 * runs before any other lock is acquired.
 */
export const commitRecipientRejection = async (
  tx: Prisma.TransactionClient,
  { envelopeId, recipientId, reason }: CommitRecipientRejectionOptions,
) => {
  const lockedEnvelope = await lockEnvelope(tx, envelopeId);

  if (lockedEnvelope.status !== DocumentStatus.PENDING) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `Document ${envelopeId} must be pending to reject`,
    });
  }

  const [rejectedRecipient] = await tx.recipient.updateManyAndReturn({
    where: {
      id: recipientId,
      envelopeId,
      signingStatus: SigningStatus.NOT_SIGNED,
    },
    data: {
      signedAt: new Date(),
      signingStatus: SigningStatus.REJECTED,
      rejectionReason: reason,
    },
  });

  if (!rejectedRecipient) {
    throw new AppError(AppErrorCode.INVALID_REQUEST, {
      message: `Recipient ${recipientId} has already actioned this document`,
    });
  }

  await tx.envelope.update({
    where: {
      id: envelopeId,
    },
    data: {
      status: DocumentStatus.REJECTED,
    },
  });

  return rejectedRecipient;
};
