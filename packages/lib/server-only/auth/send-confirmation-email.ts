import { mailer } from '@documenso/email/mailer';
import { ConfirmEmailTemplate } from '@documenso/email/templates/confirm-email';
import { prisma } from '@documenso/prisma';
import { msg } from '@lingui/core/macro';
import { createElement } from 'react';

import { getI18nInstance } from '../../client-only/providers/i18n-server';
import { formatPath, NEXT_PUBLIC_WEBAPP_URL } from '../../constants/app';
import { DOCUMENSO_INTERNAL_EMAIL, USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER } from '../../constants/email';
import { isValidReturnTo, normalizeReturnTo, withReturnTo } from '../../utils/is-valid-return-to';
import { renderEmailWithI18N } from '../../utils/render-email-with-i18n';

export type SendConfirmationEmailProps = {
  userId: number;
  returnTo?: string;
};

export const sendConfirmationEmail = async ({ userId, returnTo }: SendConfirmationEmailProps) => {
  const user = await prisma.user.findFirstOrThrow({
    where: {
      id: userId,
    },
    include: {
      verificationTokens: {
        where: {
          identifier: USER_SIGNUP_VERIFICATION_TOKEN_IDENTIFIER,
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: 1,
      },
    },
  });

  const [verificationToken] = user.verificationTokens;

  if (!verificationToken?.token) {
    throw new Error('Verification token not found for the user');
  }

  const assetBaseUrl = NEXT_PUBLIC_WEBAPP_URL() || 'http://localhost:3000';
  const normalizedReturnTo = isValidReturnTo(returnTo) ? normalizeReturnTo(returnTo) : undefined;

  // The embed sign-in popup hands its API completion URL to the sign-in form as `returnTo`.
  // That is not a page, so it must not become the Continue link after verification.
  const pageReturnTo = normalizedReturnTo?.startsWith(formatPath('/api/')) ? undefined : normalizedReturnTo;

  const confirmationLink = withReturnTo(`${assetBaseUrl}/verify-email/${verificationToken.token}`, pageReturnTo);

  const confirmationTemplate = createElement(ConfirmEmailTemplate, {
    assetBaseUrl,
    confirmationLink,
  });

  const [html, text] = await Promise.all([
    renderEmailWithI18N(confirmationTemplate),
    renderEmailWithI18N(confirmationTemplate, { plainText: true }),
  ]);

  const i18n = await getI18nInstance();

  return mailer.sendMail({
    to: {
      address: user.email,
      name: user.name || '',
    },
    from: DOCUMENSO_INTERNAL_EMAIL,
    subject: i18n._(msg`Please confirm your email`),
    html,
    text,
  });
};
