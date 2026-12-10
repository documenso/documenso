import { isValidPhoneNumber } from 'libphonenumber-js/mobile';
import { z } from 'zod';

/**
 * RFC 5322 compliant email regex.
 *
 * This is more permissive than Zod's built-in `.email()` validator which rejects
 * valid international characters (e.g. "Søren@gmail.com").
 *
 * Compiled once at module level to avoid re-compilation on every validation call.
 */
const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~\u{0080}-\u{FFFF}-]+@[a-zA-Z0-9\u{0080}-\u{FFFF}](?:[a-zA-Z0-9\u{0080}-\u{FFFF}-]{0,61}[a-zA-Z0-9\u{0080}-\u{FFFF}])?(?:\.[a-zA-Z0-9\u{0080}-\u{FFFF}](?:[a-zA-Z0-9\u{0080}-\u{FFFF}-]{0,61}[a-zA-Z0-9\u{0080}-\u{FFFF}])?)*$/u;

const DEFAULT_EMAIL_MESSAGE = 'Invalid email address';

/**
 * Creates a Zod email schema using an RFC 5322 compliant regex.
 *
 * Supports international characters in the local part and domain
 * (e.g. "Søren@gmail.com", "user@dömain.com").
 *
 * Returns a standard `ZodString` so all string methods are chainable:
 * `.min()`, `.max()`, `.trim()`, `.toLowerCase()`, `.optional()`, `.nullish()`, etc.
 *
 * @example
 * ```ts
 * zEmail()
 * zEmail().min(1).max(254)
 * zEmail().trim().toLowerCase()
 * zEmail('Email is invalid')
 * zEmail({ message: 'Email is invalid' })
 * ```
 */
export const zEmail = (options?: string | { message?: string }) => {
  const message = typeof options === 'string' ? options : (options?.message ?? DEFAULT_EMAIL_MESSAGE);

  return z.string().regex(EMAIL_REGEX, { message });
};

/**
 * The same pattern as zod 4's `z.e164()` (4.6), which the zod 3 API used here doesn't have.
 */
const PHONE_REGEX = /^\+[1-9]\d{6,14}$/;

/**
 * An E.164 mobile number, since phone recipients are meant to receive texts.
 *
 * The mobile rules can't tell US and Canadian mobiles from landlines, so those all pass. Rules change as
 * countries open new ranges, so `libphonenumber-js` needs to stay up to date.
 */
export const zPhone = () =>
  z
    .string()
    .regex(PHONE_REGEX, { message: 'Invalid phone number, expected E.164 format (e.g. +61412345678)' })
    // Only checked once the format passes, so a malformed number gets a single error.
    .refine((value) => !PHONE_REGEX.test(value) || isValidPhoneNumber(value), {
      message: 'Invalid phone number, expected a mobile number',
    });
