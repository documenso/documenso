import { prisma } from '@documenso/prisma';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import type { Envelope, Recipient } from '@prisma/client';
import { DocumentSigningOrder, EnvelopeType, RecipientRole } from '@prisma/client';
import { generateHOTP } from 'oslo/otp';

import { DOCUMENSO_ENCRYPTION_KEY } from '../../constants/crypto';
import { AppError, AppErrorCode } from '../../errors/app-error';
import { DOCUMENT_AUDIT_LOG_TYPE } from '../../types/document-audit-logs';
import { DocumentAuth } from '../../types/document-auth';
import { WEBHOOK_V2_EVENT_TYPE } from '../../types/webhook-v2';
import type { RequestMetadata } from '../../universal/extract-request-metadata';
import { createDocumentAuditLogData } from '../../utils/document-audit-logs';
import { extractDocumentAuthMethods } from '../../utils/document-auth';
import { logger } from '../../utils/logger';
import { extractRecipientEmail } from '../../utils/recipients';
import { assertRecipientCanComplete } from '../document/assert-recipient-can-complete';
import { assertRateLimit } from '../rate-limit/rate-limit-middleware';
import { requestExternal2FACodeRateLimit } from '../rate-limit/rate-limits';
import { getIsRecipientsTurnToSign } from '../recipient/get-is-recipient-turn';
import { assertSenderNotDisabled } from '../user/assert-user-not-disabled';
import { Webhook } from '../webhooks/v2/webhook';

const CODE_PERIOD_MS = 30_000;

// The recipient is not authenticated, so the message names no team or webhook. The logs carry the IDs.
const EXTERNAL_2FA_DELIVERY_FAILED_MESSAGE = 'The verification code could not be sent';

/**
 * The number of periods a code stays valid after it is issued, so about 5 minutes. The same as codes sent by email.
 */
const CODE_WINDOW = 10;

export type External2FACodeOptions = {
  envelopeId: string;
  recipientId: number;
};

export type ValidateExternal2FACodeOptions = External2FACodeOptions & {
  code: string;
};

export type FindExternal2FAWebhookOptions = {
  teamId: number;
  /**
   * Also find a webhook that is disabled and so receives nothing.
   */
  includeDisabled?: boolean;
};

export type AssertExternal2FADeliverableOptions = {
  teamId: number;
  documentAuth: Envelope['authOptions'];
  recipients: Pick<Recipient, 'role' | 'authOptions'>[];
};

export type RequestExternal2FACodeOptions = {
  token: string;
  requestMetadata?: RequestMetadata;
};

/**
 * Documenso creates and checks the code. The sender delivers it to the recipient, through a version 2 webhook.
 */
export class External2FA {
  static readonly EVENT_TYPE = WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED;

  /**
   * The recipient waits for the delivery, so the receiver gets a short budget and no retry.
   * The recipient can ask for the code again.
   */
  static readonly DELIVERY_TIMEOUT_MS = 5000;

  /**
   * Generate the current code for a recipient.
   *
   * The code is derived from the recipient and the encryption key, so nothing is stored.
   * Calls in the same period return the same code.
   */
  static async generateCode(options: External2FACodeOptions, now = Date.now()) {
    const counter = Math.floor(now / CODE_PERIOD_MS);

    return {
      code: await generateHOTP(getCodeSecret(options), counter),
      expiresAt: new Date((counter + CODE_WINDOW) * CODE_PERIOD_MS),
    };
  }

  static async validateCode({ code, ...options }: ValidateExternal2FACodeOptions) {
    const secret = getCodeSecret(options);
    const counter = Math.floor(Date.now() / CODE_PERIOD_MS);

    for (let i = 0; i < CODE_WINDOW; i++) {
      if ((await generateHOTP(secret, counter - i)) === code) {
        return true;
      }
    }

    return false;
  }

  /**
   * The webhook of a team that receives the codes, or null when the team has none.
   */
  static async findWebhook({ teamId, includeDisabled }: FindExternal2FAWebhookOptions) {
    return await Webhook.findSubscriber({
      teamId,
      type: External2FA.EVENT_TYPE,
      includeDisabled,
    });
  }

  /**
   * Throws when a recipient needs an external 2FA code and the team has no webhook that can receive it.
   *
   * Without the webhook, that recipient could never complete the document.
   */
  static async assertDeliverable({ teamId, documentAuth, recipients }: AssertExternal2FADeliverableOptions) {
    const isExternal2FARequired = recipients.some((recipient) => {
      if (recipient.role === RecipientRole.CC) {
        return false;
      }

      const { derivedRecipientAccessAuth } = extractDocumentAuthMethods({
        documentAuth,
        recipientAuth: recipient.authOptions,
      });

      return derivedRecipientAccessAuth.includes(DocumentAuth.EXTERNAL_TWO_FACTOR_AUTH);
    });

    if (!isExternal2FARequired) {
      return;
    }

    const webhook = await External2FA.findWebhook({ teamId });

    if (!webhook) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message:
          'A recipient requires external 2FA, but the team has no endpoint for the codes. Set one up in Team Settings > Webhooks.',
      });
    }
  }

  /**
   * Hand the current code of a recipient to the webhook of the sender, who delivers it to the recipient.
   *
   * The code goes straight into the signed request. It must never reach a job payload, a log or the database.
   */
  static async requestCode({ token, requestMetadata }: RequestExternal2FACodeOptions) {
    const recipient = await prisma.recipient.findFirst({
      where: {
        token,
        envelope: {
          type: EnvelopeType.DOCUMENT,
        },
      },
      include: {
        envelope: {
          select: {
            id: true,
            status: true,
            authOptions: true,
            userId: true,
            teamId: true,
            documentMeta: {
              select: {
                signingOrder: true,
              },
            },
          },
        },
      },
    });

    // The signing token is a credential, so it must never be a rate limit key. An unknown token has no
    // recipient ID, so it counts against the IP alone, which is held to the lower per-recipient max.
    assertRateLimit(
      await requestExternal2FACodeRateLimit.check({
        ip: requestMetadata?.ipAddress ?? 'unknown',
        identifier: recipient ? String(recipient.id) : undefined,
      }),
    );

    if (!recipient) {
      throw new AppError(AppErrorCode.NOT_FOUND, {
        message: 'Document not found',
      });
    }

    const { envelope } = recipient;

    await assertSenderNotDisabled({ userId: envelope.userId });

    assertRecipientCanComplete(envelope, recipient);

    if (envelope.documentMeta?.signingOrder === DocumentSigningOrder.SEQUENTIAL) {
      const isRecipientsTurn = await getIsRecipientsTurnToSign({
        token: recipient.token,
      });

      if (!isRecipientsTurn) {
        throw new AppError(AppErrorCode.RECIPIENT_OUT_OF_TURN, {
          message: 'It is not your turn to sign this document',
          statusCode: 400,
        });
      }
    }

    const { derivedRecipientAccessAuth } = extractDocumentAuthMethods({
      documentAuth: envelope.authOptions,
      recipientAuth: recipient.authOptions,
    });

    if (!derivedRecipientAccessAuth.includes(DocumentAuth.EXTERNAL_TWO_FACTOR_AUTH)) {
      throw new AppError(AppErrorCode.INVALID_REQUEST, {
        message: 'External 2FA is not required for this recipient',
      });
    }

    const webhook = await External2FA.findWebhook({ teamId: envelope.teamId });

    if (!webhook) {
      logger.warn({
        msg: 'External 2FA code requested, but the team has no webhook for the codes',
        teamId: envelope.teamId,
        envelopeId: envelope.id,
        recipientId: recipient.id,
      });

      throw new AppError(AppErrorCode.EXTERNAL_2FA_DELIVERY_FAILED, {
        message: EXTERNAL_2FA_DELIVERY_FAILED_MESSAGE,
      });
    }

    const { code, expiresAt } = await External2FA.generateCode({
      envelopeId: envelope.id,
      recipientId: recipient.id,
    });

    const result = await Webhook.sendSync({
      webhook,
      type: External2FA.EVENT_TYPE,
      data: {
        envelopeId: envelope.id,
        recipientId: recipient.id,
        code,
        expiresAt: expiresAt.toISOString(),
      },
      timeoutMs: External2FA.DELIVERY_TIMEOUT_MS,
    });

    if (!result.success) {
      logger.warn({
        msg: 'External 2FA code delivery failed',
        webhookId: webhook.id,
        eventId: result.eventId,
        envelopeId: envelope.id,
        recipientId: recipient.id,
        responseCode: result.responseCode,
        error: result.error,
      });

      throw new AppError(AppErrorCode.EXTERNAL_2FA_DELIVERY_FAILED, {
        message: EXTERNAL_2FA_DELIVERY_FAILED_MESSAGE,
      });
    }

    await prisma.documentAuditLog.create({
      data: createDocumentAuditLogData({
        type: DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_ACCESS_AUTH_2FA_REQUESTED,
        envelopeId: envelope.id,
        requestMetadata,
        data: {
          recipientEmail: extractRecipientEmail(recipient),
          recipientName: recipient.name,
          recipientId: recipient.id,
          method: 'external',
        },
      }),
    });

    return {
      expiresAt,
    };
  }
}

const getCodeSecret = ({ envelopeId, recipientId }: External2FACodeOptions) => {
  if (!DOCUMENSO_ENCRYPTION_KEY) {
    throw new Error('Missing DOCUMENSO_ENCRYPTION_KEY');
  }

  return hmac(sha256, DOCUMENSO_ENCRYPTION_KEY, `external-2fa|v1|recipient:${recipientId}|id:${envelopeId}`);
};
