import { ZSupportedLanguageCodeSchema } from '@documenso/lib/constants/locales';
import { z } from 'zod';

import { ZCssVarsSchema } from './css-vars';
import { ZRecipientIdentifierRequestSchema } from './recipient';
import type { TRecipientIdentifier, TRecipientIdentifierType } from './recipient-identifier';

export const ZBaseEmbedDataSchema = z.object({
  darkModeDisabled: z.boolean().optional().default(false),
  css: z
    .string()
    .optional()
    .transform((value) => value || undefined),
  cssVars: ZCssVarsSchema.optional().default({}),
  language: ZSupportedLanguageCodeSchema.optional(),
});

type EmbedRecipientIdentifierData = {
  email?: string;
  lockEmail: boolean;
  identifierType?: TRecipientIdentifierType;
  identifierValue?: string;
  lockIdentifier?: boolean;
};

/**
 * `email` and `lockEmail` are kept for existing embeds; the identifier fields and `lockIdentifier` take precedence.
 */
export const transformEmbedRecipientIdentifier = <T extends EmbedRecipientIdentifierData>(
  { email, lockEmail, identifierType, identifierValue, lockIdentifier, ...data }: T,
  ctx: z.RefinementCtx,
) => {
  // Typed as a union so checking `identifierType` narrows `identifierValue` on the parsed data.
  let identifier: TRecipientIdentifier | { identifierType?: undefined; identifierValue?: undefined } = email
    ? { identifierType: 'email', identifierValue: email }
    : {};

  if (identifierType !== undefined || identifierValue !== undefined) {
    const result = ZRecipientIdentifierRequestSchema.safeParse({ identifierType, identifierValue });

    if (!result.success) {
      for (const issue of result.error.issues) {
        ctx.addIssue(issue);
      }

      return z.NEVER;
    }

    if (result.data.identifierValue) {
      identifier = result.data;
    }
  }

  return {
    ...data,
    ...identifier,
    lockIdentifier: lockIdentifier ?? lockEmail,
  };
};
