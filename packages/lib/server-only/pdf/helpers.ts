import path from 'node:path';
import { MAX_POSTGRES_INT } from '@documenso/lib/constants/app';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { FIELD_META_DEFAULT_VALUES, ZEnvelopeFieldAndMetaSchema } from '@documenso/lib/types/field-meta';
import { FontLibrary } from '@documenso/skia-canvas';
import { CheckboxValidationRules } from '@documenso/ui/primitives/document-flow/field-items-advanced-settings/constants';
import { FieldType } from '@prisma/client';
import { z } from 'zod';

import { validateCheckboxField } from '../../advanced-fields-validation/validate-checkbox';
import { assertFieldMetaValid } from '../field/validate-field-meta';

/**
 * Ensure all required fonts are registered in the skia-canvas FontLibrary.
 *
 * Fonts are registered once per process and retained — calling this multiple
 * times is a no-op after the first invocation.
 */
export const ensureFontLibrary = () => {
  const fontPath = path.join(process.cwd(), 'public/fonts');

  if (!FontLibrary.has('Caveat')) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    FontLibrary.use({
      ['Caveat']: [path.join(fontPath, 'caveat.ttf')],
    });
  }

  if (!FontLibrary.has('Inter')) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    FontLibrary.use({
      ['Inter']: [path.join(fontPath, 'inter-variablefont_opsz,wght.ttf')],
    });
  }

  if (!FontLibrary.has('Noto Sans')) {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    FontLibrary.use({
      ['Noto Sans']: [path.join(fontPath, 'noto-sans.ttf')],
      ['Noto Sans Japanese']: [path.join(fontPath, 'noto-sans-japanese.ttf')],
      ['Noto Sans Chinese']: [path.join(fontPath, 'noto-sans-chinese.ttf')],
      ['Noto Sans Korean']: [path.join(fontPath, 'noto-sans-korean.ttf')],
    });
  }
};

const CHECKBOX_VALIDATION_RULES = new Map([
  ['atLeast', CheckboxValidationRules.SELECT_AT_LEAST],
  ['exactly', CheckboxValidationRules.SELECT_EXACTLY],
  ['atMost', CheckboxValidationRules.SELECT_AT_MOST],
]);

const ZPlaceholderFieldType = z.nativeEnum(FieldType);

export const parseFieldPlaceholder = (value: string) => {
  const [fieldType, recipient, ...properties] = splitUnescaped(value, ',');
  const type = ZPlaceholderFieldType.safeParse(fieldType.toUpperCase()).data;

  const recipientMatch = recipient?.match(/^r(\d+)$/i);

  // The positioning API can target a named placeholder without a recipient.
  if (!type || !recipientMatch) {
    return;
  }

  const recipientIndex = Number(recipientMatch[1]);

  // Auto-created recipients store this index in signingOrder.
  if (recipientIndex < 1 || recipientIndex > MAX_POSTGRES_INT) {
    return;
  }

  const isSelection = type === FieldType.CHECKBOX || type === FieldType.RADIO || type === FieldType.DROPDOWN;
  const raw: Record<string, string> = {};

  for (const property of properties) {
    const separator = property.indexOf('=');
    const key = separator > 0 ? property.slice(0, separator).trim() : '';

    if (!key) {
      if (isSelection) {
        throw new AppError(AppErrorCode.INVALID_BODY, {
          message: 'Selection placeholder properties must use key=value syntax',
        });
      }

      continue;
    }

    raw[key] = property.slice(separator + 1).trim();
  }

  const parsedFieldAndMeta = ZEnvelopeFieldAndMetaSchema.safeParse({
    type,
    fieldMeta: parseFieldMetaFromPlaceholder(raw, type),
  });

  if (!parsedFieldAndMeta.success) {
    const reason = parsedFieldAndMeta.error.issues
      .map(({ code, path }) => (path.length > 0 ? `${path.join('.')}: ${code}` : code))
      .join('; ');

    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: reason,
    });
  }

  const fieldAndMeta = parsedFieldAndMeta.data;
  const { fieldMeta } = fieldAndMeta;

  if (fieldMeta?.type === 'checkbox' || fieldMeta?.type === 'radio' || fieldMeta?.type === 'dropdown') {
    assertFieldMetaValid({ type, fieldMeta });

    const checked =
      fieldMeta.type === 'dropdown'
        ? []
        : (fieldMeta.values?.filter((option) => option.checked).map((option) => option.value) ?? []);
    const hasDefault = fieldMeta.type === 'dropdown' ? Boolean(fieldMeta.defaultValue) : checked.length > 0;

    if (fieldMeta.readOnly && !hasDefault) {
      throw new AppError(AppErrorCode.INVALID_BODY, { message: 'A read-only selection needs a default value' });
    }

    // Sending ignores invalid preselection, but a PDF author gets no editor warning.
    if (fieldMeta.type === 'checkbox' && checked.length > 0 && fieldMeta.validationRule) {
      const errors = validateCheckboxField(checked, fieldMeta, true);

      if (errors.length > 0) {
        throw new AppError(AppErrorCode.INVALID_BODY, { message: errors.join('. ') });
      }
    }
  }

  return { recipientIndex, fieldAndMeta };
};

const splitUnescaped = (value: string, delimiter: ',' | '|') => {
  const parts: string[] = [];
  let start = 0;

  for (let index = 0; index < value.length; index++) {
    if (value[index] === '\\') {
      index++;
    } else if (value[index] === delimiter) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }

  parts.push(value.slice(start).trim());

  return parts;
};

const unescapeValue = (value: string) => value.replace(/\\([,=|\\])/g, '$1');

const normalizeOption = (value: string) => unescapeValue(value).replace(/\s+/g, ' ').trim();

const parseOptions = (value: string) => splitUnescaped(value, '|').map(normalizeOption).filter(Boolean);

const parseFieldMetaFromPlaceholder = (raw: Record<string, string>, type: FieldType) => {
  if (type === FieldType.SIGNATURE || type === FieldType.FREE_SIGNATURE || Object.keys(raw).length === 0) {
    return;
  }

  const isSelection = type === FieldType.CHECKBOX || type === FieldType.RADIO || type === FieldType.DROPDOWN;
  const meta: Record<string, unknown> = isSelection
    ? { ...FIELD_META_DEFAULT_VALUES[type] }
    : { type: type.toLowerCase() };

  for (const [property, value] of Object.entries(raw)) {
    if (property === 'readOnly' || property === 'required') {
      if (isSelection && !/^(true|false)$/i.test(value)) {
        throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Invalid selection field flag' });
      }

      meta[property] = value.toLowerCase() === 'true';
    } else if (['fontSize', 'maxValue', 'minValue', 'characterLimit'].includes(property)) {
      const number = value === '' ? Number.NaN : Number(value);

      if (Number.isFinite(number)) {
        meta[property] = number;
      } else if (isSelection && property === 'fontSize') {
        throw new AppError(AppErrorCode.INVALID_BODY, {
          message: 'Invalid selection field font size',
        });
      }
    } else if (!isSelection || property === 'direction') {
      meta[property] = unescapeValue(value);
    }
  }

  if (!isSelection) {
    return meta;
  }

  const defaultKeys = ['defaultValue', 'default', 'selected'].filter((key) => raw[key] !== undefined);

  if (defaultKeys.length > 1) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Specify only one of selected, default, or defaultValue',
    });
  }

  const rawDefaultValue = defaultKeys.length === 1 ? raw[defaultKeys[0]] : undefined;
  const hasValidation = raw.validationRule !== undefined || raw.validationLength !== undefined;

  if (raw.options === undefined && rawDefaultValue === undefined && raw.checked === undefined && !hasValidation) {
    return meta;
  }

  if (type === FieldType.CHECKBOX && rawDefaultValue !== undefined) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Checkbox placeholders use checked instead of selected or default',
    });
  }

  if (type !== FieldType.CHECKBOX && raw.checked !== undefined) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Only checkbox placeholders support checked',
    });
  }

  const options = parseOptions(raw.options ?? '');

  if (hasValidation) {
    const rule = CHECKBOX_VALIDATION_RULES.get(raw.validationRule);
    const length = Number(raw.validationLength);

    if (type !== FieldType.CHECKBOX || !rule || !Number.isInteger(length) || length <= 0) {
      throw new AppError(AppErrorCode.INVALID_BODY, {
        message: 'Expected a checkbox rule and a positive integer count',
      });
    }

    meta.validationRule = rule;
    meta.validationLength = length;
  }

  const selected = rawDefaultValue === undefined ? undefined : normalizeOption(rawDefaultValue);

  if (rawDefaultValue !== undefined && !selected) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Preselected value cannot be empty',
    });
  }

  if (type === FieldType.DROPDOWN) {
    return { ...meta, values: options.map((value) => ({ value })), defaultValue: selected };
  }

  const checked = type === FieldType.CHECKBOX ? parseOptions(raw.checked ?? '') : selected ? [selected] : [];

  if (type === FieldType.CHECKBOX && raw.checked !== undefined && checked.length === 0) {
    throw new AppError(AppErrorCode.INVALID_BODY, {
      message: 'Preselected values cannot be empty',
    });
  }

  if (checked.some((value) => !options.includes(value))) {
    throw new AppError(AppErrorCode.INVALID_BODY, { message: 'Preselected values must match the options' });
  }

  return {
    ...meta,
    values: options.map((value, index) => ({ id: index + 1, value, checked: checked.includes(value) })),
  };
};
