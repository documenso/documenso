import { DocumentRecipientSignedEmailTemplate } from '@documenso/email/templates/document-recipient-signed';
import { prisma } from '@documenso/prisma';
import { msg } from '@lingui/core/macro';
import { DocumentSigningOrder, EnvelopeType } from '@prisma/client';
import { createElement } from 'react';

import { getI18nInstance } from '../../../client-only/providers/i18n-server';
import { NEXT_PUBLIC_WEBAPP_URL } from '../../../constants/app';
import { getEmailContext } from '../../../server-only/email/get-email-context';
import { extractDerivedDocumentEmailSettings } from '../../../types/document-email';
import { isTspEnvelope } from '../../../types/signature-level';
import { unsafeBuildEnvelopeIdQuery } from '../../../utils/envelope';
import { getRecipientsInActiveSigningStep } from '../../../utils/recipient-groups';
import { isRecipientBefore, isRecipientEmailEqual } from '../../../utils/recipients';
import { renderEmailWithI18N } from '../../../utils/render-email-with-i18n';
import type { JobRunIO } from '../../client/_internal/job';
import type { TSendRecipientSignedEmailJobDefinition } from './send-recipient-signed-email';

export const run = async ({ payload, io }: { payload: TSendRecipientSignedEmailJobDefinition; io: JobRunIO }) => {
  const { documentId, recipientId } = payload;

  const envelope = await prisma.envelope.findFirst({
    where: {
      ...unsafeBuildEnvelopeIdQuery(
        {
          type: 'documentId',
          id: documentId,
        },
        EnvelopeType.DOCUMENT,
      ),
      recipients: {
        some: {
          id: recipientId,
        },
      },
    },
    include: {
      recipients: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
        },
      },
      documentMeta: true,
    },
  });

  if (!envelope) {
    throw new Error('Document not found');
  }

  const recipient = envelope.recipients.find((envelopeRecipient) => envelopeRecipient.id === recipientId);

  if (!recipient) {
    throw new Error('Recipient not found');
  }

  const isRecipientSignedEmailEnabled = extractDerivedDocumentEmailSettings(envelope.documentMeta).recipientSigned;

  if (!isRecipientSignedEmailEnabled) {
    return;
  }

  const { name: recipientName } = recipient;
  const { user: owner } = envelope;

  const recipientReference = recipientName || recipient.identifierValue;

  // Don't send notification if the owner is the one who signed.
  if (isRecipientEmailEqual(recipient, owner.email)) {
    return;
  }

  const { branding, emailLanguage, senderEmail, emailTransport } = await getEmailContext({
    emailType: 'INTERNAL',
    source: {
      type: 'team',
      teamId: envelope.teamId,
    },
    meta: envelope.documentMeta,
  });

  const sequencing = { strictlySequential: isTspEnvelope(envelope) };

  const activeRecipients =
    envelope.documentMeta.signingOrder === DocumentSigningOrder.SEQUENTIAL
      ? getRecipientsInActiveSigningStep(envelope.recipients, sequencing)
      : [];

  // Peers still pending in the signer's own step mean the document hasn't moved on yet.
  const hasAdvancedToNextStep = activeRecipients.every((activeRecipient) =>
    isRecipientBefore(recipient, activeRecipient, sequencing),
  );

  // Phone recipients are never notified, so the owner has to hand the document over to them.
  const phoneNextSigners = hasAdvancedToNextStep
    ? activeRecipients
        .filter((activeRecipient) => activeRecipient.identifierType === 'phone')
        .map((activeRecipient) => activeRecipient.name || activeRecipient.identifierValue)
    : [];

  const assetBaseUrl = NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000';

  const i18n = await getI18nInstance(emailLanguage);

  const template = createElement(DocumentRecipientSignedEmailTemplate, {
    documentName: envelope.title,
    recipientName,
    recipientEmail: recipient.identifierValue,
    phoneNextSigners: phoneNextSigners.join(', ') || undefined,
    assetBaseUrl,
  });

  await io.runTask('send-recipient-signed-email', async () => {
    const [html, text] = await Promise.all([
      renderEmailWithI18N(template, { lang: emailLanguage, branding }),
      renderEmailWithI18N(template, {
        lang: emailLanguage,
        branding,
        plainText: true,
      }),
    ]);

    await emailTransport.sendMail({
      to: {
        name: owner.name ?? '',
        address: owner.email,
      },
      from: senderEmail,
      subject: i18n._(msg`${recipientReference} has signed "${envelope.title}"`),
      html,
      text,
    });
  });
};
