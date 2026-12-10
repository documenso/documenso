import { describe, expect, it } from 'vitest';

import { zPhone } from './zod';

const getIssues = (value: string) => {
  const result = zPhone().safeParse(value);

  return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe('zPhone', () => {
  it('accepts mobile numbers in E.164 format', () => {
    expect(getIssues('+61412345678')).toEqual([]);
    expect(getIssues('+447911123456')).toEqual([]);
  });

  it('accepts US and Canadian numbers, whose mobiles and landlines share the same ranges', () => {
    expect(getIssues('+12025550123')).toEqual([]);
  });

  it('rejects valid numbers that are not mobiles', () => {
    expect(getIssues('+61298765432')).toEqual(['Invalid phone number, expected a mobile number']);
    expect(getIssues('+611800123456')).toEqual(['Invalid phone number, expected a mobile number']);
  });

  it('rejects anything not in E.164 format with a single error', () => {
    const formatIssue = ['Invalid phone number, expected E.164 format (e.g. +61412345678)'];

    expect(getIssues('+61 412 345 678')).toEqual(formatIssue);
    expect(getIssues('0412345678')).toEqual(formatIssue);
    expect(getIssues('+0412345678')).toEqual(formatIssue);
  });

  it('rejects emails, including ones that start with a valid number', () => {
    const formatIssue = ['Invalid phone number, expected E.164 format (e.g. +61412345678)'];

    expect(getIssues('signer@documenso.com')).toEqual(formatIssue);
    expect(getIssues('+61412345678@documenso.com')).toEqual(formatIssue);
    expect(getIssues('+61412345678\nsigner@documenso.com')).toEqual(formatIssue);
  });
});
