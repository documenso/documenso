// Kept out of `template.ts`, whose lingui macros don't compile in Playwright or the seed scripts. Server
// utilities those load, such as `utils/recipients.ts`, import from here.
export const TEMPLATE_RECIPIENT_EMAIL_PLACEHOLDER_REGEX = /recipient\.\d+@documenso\.com/i;

export const isTemplateRecipientEmailPlaceholder = (email: string) => {
  return TEMPLATE_RECIPIENT_EMAIL_PLACEHOLDER_REGEX.test(email);
};
