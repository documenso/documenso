import { AdminRuleEngine } from '@documenso/ee/server-only/admin-rules/admin-rule-engine';
import { mailer } from '@documenso/email/mailer';
import DocumentRejectedEmail from '@documenso/email/templates/document-rejected';
import DocumentRejectionConfirmedEmail from '@documenso/email/templates/document-rejection-confirmed';
import { extractRecipientEmail, isRecipientEmailValidForSending } from '@documenso/lib/utils/recipients';
import { prisma } from '@documenso/prisma';
import { msg } from '@lingui/core/macro';
import { EnvelopeType, SendStatus, SigningStatus } from '@prisma/client';
import { createElement } from 'react';

import { getI18nInstance } from '../../../client-only/providers/i18n-server';
import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { DOCUMENSO_INTERNAL_EMAIL } from '../../../constants/email';
import { getEmailContext } from '../../../server-only/email/get-email-context';
import { extractDerivedDocumentEmailSettings } from '../../../types/document-email';
import { unsafeBuildEnvelopeIdQuery } from '../../../utils/envelope';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';
import { formatDocumentsPath } from '../../../utils/teams';
import type { JobRunIO } from '../../client/_internal/job';
import type { TSendSigningRejectionEmailsJobDefinition } from './send-rejection-emails';

export const run = async ({ payload, io }: { payload: TSendSigningRejectionEmailsJobDefinition; io: JobRunIO }) => {
  const { documentId, recipientId } = payload;

  const [envelope, recipient] = await Promise.all([
    prisma.envelope.findFirstOrThrow({
      where: unsafeBuildEnvelopeIdQuery(
        {
          type: 'documentId',
          id: documentId,
        },
        EnvelopeType.DOCUMENT,
      ),
      include: {
        user: {
          select: {
            id: true,
            email: true,
            name: true,
            createdAt: true,
            twoFactorEnabled: true,
          },
        },
        documentMeta: true,
        recipients: {
          select: {
            identifierType: true,
            identifierValue: true,
          },
        },
        team: {
          select: {
            id: true,
            teamEmail: true,
            name: true,
            url: true,
          },
        },
      },
    }),
    prisma.recipient.findFirstOrThrow({
      where: {
        id: recipientId,
        signingStatus: SigningStatus.REJECTED,
      },
    }),
  ]);

  const { user: documentOwner } = envelope;

  const isEmailEnabled = extractDerivedDocumentEmailSettings(envelope.documentMeta).recipientSigningRequest;

  if (!isEmailEnabled) {
    return;
  }

  const {
    branding,
    emailLanguage,
    senderEmail,
    replyToEmail,
    organisationId,
    organisationType,
    organisationName,
    claims,
    emailsDisabled,
    emailTransport,
  } = await getEmailContext({
    emailType: 'RECIPIENT',
    source: {
      type: 'team',
      teamId: envelope.teamId,
    },
    meta: envelope.documentMeta,
  });

  const i18n = await getI18nInstance(emailLanguage);

  // Send confirmation email to the recipient who rejected.
  // Skipped when the organisation has email sending disabled, since this is sent on its behalf.
  // The owner notification below intentionally uses the internal Documenso email, so it still sends.
  const shouldEmailRecipient = !emailsDisabled && isRecipientEmailValidForSending(recipient);

  // One check covers both emails, so a block stops them both.
  const adminRuleResult = await io.runTask('check-admin-rules', async () => {
    const adminRuleEngine = new AdminRuleEngine();

    const result = await adminRuleEngine.run({
      trigger: 'EMAIL_SENT',
      envelope: {
        ...envelope,
        team: {
          id: envelope.team.id,
          url: envelope.team.url,
          name: envelope.team.name,
          organisation: {
            id: organisationId,
            type: organisationType,
            name: organisationName,
            organisationClaim: claims,
          },
        },
      },
      sender: documentOwner,
      emailType: 'rejected',
      recipients: [
        ...(shouldEmailRecipient ? [recipient] : []),
        {
          identifierType: 'email',
          identifierValue: documentOwner.email,
        },
      ],
    });

    return {
      isBlocked: result.isBlocked,
      hasDisabledEmails: result.hasDisabledEmails,
    };
  });

  if (adminRuleResult.isBlocked) {
    io.logger.info(`Rejection emails for recipient ${recipient.id} blocked by an admin rule`);

    return;
  }

  // A rule that turns off the organisation's emails also stops the confirmation, as if they were
  // already off. The owner's notification still sends.
  if (shouldEmailRecipient && !adminRuleResult.hasDisabledEmails) {
    await io.runTask('send-rejection-confirmation-email', async () => {
      const recipientTemplate = createElement(DocumentRejectionConfirmedEmail, {
        recipientName: recipient.name,
        documentName: envelope.title,
        documentOwnerName: envelope.user.name || envelope.user.email,
        reason: recipient.rejectionReason || '',
        assetBaseUrl: NEXT_PUBLIC_WEBAPP_URL(),
      });

      const [html, text] = await Promise.all([
        renderEmailWithI18N(recipientTemplate, { lang: emailLanguage, branding }),
        renderEmailWithI18N(recipientTemplate, {
          lang: emailLanguage,
          branding,
          plainText: true,
        }),
      ]);

      await emailTransport.sendMail({
        to: {
          name: recipient.name,
          address: extractRecipientEmail(recipient),
        },
        from: senderEmail,
        replyTo: replyToEmail,
        subject: i18n._(msg`Document "${envelope.title}" - Rejection Confirmed`),
        html,
        text,
      });
    });
  }

  // Send notification email to document owner
  await io.runTask('send-owner-notification-email', async () => {
    const ownerTemplate = createElement(DocumentRejectedEmail, {
      recipientName: recipient.name || recipient.identifierValue,
      documentName: envelope.title,
      documentUrl: `${NEXT_PUBLIC_WEBAPP_URL()}${formatDocumentsPath(envelope.team?.url)}/${envelope.id}`,
      rejectionReason: recipient.rejectionReason || '',
      assetBaseUrl: NEXT_PUBLIC_WEBAPP_URL(),
    });

    const [html, text] = await Promise.all([
      renderEmailWithI18N(ownerTemplate, { lang: emailLanguage, branding }),
      renderEmailWithI18N(ownerTemplate, {
        lang: emailLanguage,
        branding,
        plainText: true,
      }),
    ]);

    await mailer.sendMail({
      to: {
        name: documentOwner.name || '',
        address: documentOwner.email,
      },
      from: DOCUMENSO_INTERNAL_EMAIL, // Purposefully using internal email here.
      subject: i18n._(msg`Document "${envelope.title}" - Rejected by ${recipient.name || recipient.identifierValue}`),
      html,
      text,
    });
  });

  await io.runTask('update-recipient', async () => {
    await prisma.recipient.update({
      where: {
        id: recipient.id,
      },
      data: {
        sendStatus: SendStatus.SENT,
      },
    });
  });
};
