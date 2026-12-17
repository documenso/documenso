import { describe, expect, it } from 'vitest';

import { AppError } from '../../errors/app-error';
import { convertPlaceholdersToFieldInputs } from './auto-place-fields';
import { parseFieldPlaceholder } from './helpers';

describe('PDF field placeholders', () => {
  it('preserves escaped delimiters and option order in preselected checkboxes', () => {
    const field = parseFieldPlaceholder(
      String.raw`CHECKBOX, R2, options= Sales\|Ops || Legal\,   Compliance | A\=B | C\\|D, checked=Sales\|Ops|A=B, validationRule=atLeast, validationLength=2, readOnly=true`,
    );

    expect(field).toMatchObject({
      recipientIndex: 2,
      fieldAndMeta: {
        type: 'CHECKBOX',
        fieldMeta: {
          type: 'checkbox',
          validationRule: 'Select at least',
          validationLength: 2,
          readOnly: true,
          values: [
            { id: 1, value: 'Sales|Ops', checked: true },
            { id: 2, value: 'Legal, Compliance', checked: false },
            { id: 3, value: 'A=B', checked: true },
            { id: 4, value: 'C\\', checked: false },
            { id: 5, value: 'D', checked: false },
          ],
        },
      },
    });
  });

  it('allows an editable checkbox to start empty even when required', () => {
    const field = parseFieldPlaceholder(
      'checkbox, r1, options=A|B, validationRule=atMost, validationLength=1, required=true',
    );

    expect(field?.fieldAndMeta.fieldMeta).toMatchObject({
      required: true,
      validationRule: 'Select at most',
      validationLength: 1,
      values: [
        { value: 'A', checked: false },
        { value: 'B', checked: false },
      ],
    });
  });

  it('rejects invalid counts, incomplete constraints and incompatible checkbox defaults', () => {
    for (const constraint of [
      'validationRule=exactly, validationLength=3',
      'validationRule=atLeast, validationLength=3',
      'validationRule=atMost, validationLength=3',
      'validationRule=exactly, validationLength=1.5',
      'validationRule=exactly, validationLength=-1',
      'validationRule=exactly, validationLength=0',
      'validationRule=exactly, validationLength=abc',
      'validationRule=atMost, validationLength=Infinity',
      'validationRule=exactly, validationLength=',
      'validationRule=exactly',
      'validationLength=abc',
      'validationRule=, validationLength=1',
      'validationLength=1',
      'validationRule=unknown, validationLength=1',
      'checked=A, validationRule=exactly, validationLength=2',
      'checked=A|B, validationRule=atMost, validationLength=1, readOnly=true',
      'readOnly=true, validationRule=atLeast, validationLength=1',
      'readOnly=true, required=true, checked=A',
    ]) {
      expect(() => parseFieldPlaceholder(`checkbox, r1, options=A|B, ${constraint}`), constraint).toThrow(AppError);
    }
  });

  it('maps radio and dropdown defaults to their respective editor metadata', () => {
    const radio = parseFieldPlaceholder('radio, r1, options=Yes|No, default=No, direction=horizontal');
    const dropdown = parseFieldPlaceholder(String.raw`dropdown, r1, options=A\|B|C, selected=A\|B, fontSize=14`);

    expect(radio?.fieldAndMeta.fieldMeta).toMatchObject({
      type: 'radio',
      direction: 'horizontal',
      values: [
        { id: 1, value: 'Yes', checked: false },
        { id: 2, value: 'No', checked: true },
      ],
    });
    expect(dropdown?.fieldAndMeta.fieldMeta).toMatchObject({
      type: 'dropdown',
      values: [{ value: 'A|B' }, { value: 'C' }],
      defaultValue: 'A|B',
      fontSize: 14,
    });
  });

  it('rejects missing options, unknown defaults, malformed syntax, duplicate dropdown choices and unusable locked fields', () => {
    for (const placeholder of [
      'checkbox, r1, validationRule=atLeast, validationLength=1',
      'radio, r1, options=A|B, validationRule=exactly, validationLength=1',
      'checkbox, r1, checked=A',
      'checkbox, r1, options=A|B, checked=C',
      'checkbox, r1, options=A|B, checked=',
      'checkbox, r1, options=A|B, checked=||',
      'checkbox, r1, options=A|B, selected=A',
      'checkbox, r1, options=A|B, default=A',
      'checkbox, r1, options=A|B, required=maybe',
      'checkbox, r1, options=A|B, required',
      'checkbox, r1, options=A|B, fontSize=',
      'checkbox, r1, options=A|B, fontSize=abc',
      'checkbox, r1, options=A|B, fontSize=Infinity',
      'checkbox, r1, options=A|B, fontSize=5',
      'checkbox, r1, options=A|B, fontSize=97',
      'radio, r1, options=||',
      'radio, r1, selected=A',
      'radio, r1, options=A|B, checked=A',
      'radio, r1, options=A|B, selected=',
      'radio, r1, options=A|B, selected=C',
      'radio, r1, options=A|B, default=A, selected=B',
      'radio, r1, options=A|B, direction=diagonal',
      'radio, r1, options=A|B, selected=A, readOnly=true, required=true',
      'dropdown, r1, options=A|A',
      'dropdown, r1, options=Legal, Compliance|Sales',
      'dropdown, r1, options=A|B, checked=A',
      'dropdown, r1, options=A|B, defaultValue=',
      'dropdown, r1, options=A|B, defaultValue=A, selected=B',
      'dropdown, r1, options=A|B, defaultValue=, selected=B',
      'dropdown, r1, options=A|B, defaultValue=C',
      'dropdown, r1, options=A|B, readOnly=true',
    ]) {
      expect(() => parseFieldPlaceholder(placeholder), placeholder).toThrow(AppError);
    }

    for (const ignored of [
      'unknown, r1',
      'signature',
      'checkbox, r0, options=A|B',
      'checkbox, r2147483648, options=A|B',
    ]) {
      expect(parseFieldPlaceholder(ignored), ignored).toBeUndefined();
    }
  });

  it('keeps existing field defaults, numeric limits and literal text intact', () => {
    expect(parseFieldPlaceholder('  SiGnAtUrE , r1, fontSize=36')?.fieldAndMeta).toMatchObject({
      type: 'SIGNATURE',
      fieldMeta: { type: 'signature', fontSize: 18 },
    });
    expect(parseFieldPlaceholder('checkbox, r1')?.fieldAndMeta.fieldMeta).toMatchObject({
      values: [{ id: 1, value: '', checked: false }],
    });
    expect(
      parseFieldPlaceholder('number, r1, minValue=0, maxValue=100, value=50')?.fieldAndMeta.fieldMeta,
    ).toMatchObject({
      minValue: 0,
      maxValue: 100,
      value: '50',
    });
    expect(
      parseFieldPlaceholder(String.raw`text, r1, required=TRUE, label=Company, text=A=B\, C\D`)?.fieldAndMeta.fieldMeta,
    ).toMatchObject({
      required: true,
      label: 'Company',
      text: 'A=B, C\\D',
    });

    const numberMeta = parseFieldPlaceholder('number, r1, minValue=, maxValue=Infinity, fontSize, value=50')
      ?.fieldAndMeta.fieldMeta;

    expect(numberMeta).toMatchObject({
      type: 'number',
      value: '50',
    });
    expect(numberMeta).not.toHaveProperty('minValue');
    expect(numberMeta).not.toHaveProperty('maxValue');
    expect(numberMeta).not.toHaveProperty('fontSize');

    const emptyLimitTextMeta = parseFieldPlaceholder('text, r1, characterLimit=, required')?.fieldAndMeta.fieldMeta;

    expect(emptyLimitTextMeta).not.toHaveProperty('characterLimit');
    expect(emptyLimitTextMeta).not.toHaveProperty('required');

    const infiniteLimitTextMeta = parseFieldPlaceholder('text, r1, characterLimit=Infinity')?.fieldAndMeta.fieldMeta;

    expect(infiniteLimitTextMeta).not.toHaveProperty('characterLimit');

    const ignoredLabelCheckbox = parseFieldPlaceholder('checkbox, r1, options=A|B, label=Contact, placeholder=Pick')
      ?.fieldAndMeta.fieldMeta;

    expect(ignoredLabelCheckbox).not.toHaveProperty('label');
    expect(ignoredLabelCheckbox).not.toHaveProperty('placeholder');
  });

  it('expands selection fields and clamps coordinates within page bounds', () => {
    const vertical = parseFieldPlaceholder('checkbox, r1, options=A|B|C, fontSize=24');
    const horizontal = parseFieldPlaceholder('checkbox, r1, options=A|B|C, fontSize=24, direction=horizontal');

    if (!vertical || !horizontal) {
      expect.unreachable('Expected parsed placeholders');
    }

    const [topField, bottomField, wideHorizontalField] = convertPlaceholdersToFieldInputs(
      [
        {
          ...vertical,
          pageIndex: 0,
          bbox: { x: 40, y: 788, width: 120, height: 10 },
          pageWidth: 612,
          pageHeight: 792,
        },
        {
          ...vertical,
          pageIndex: 0,
          bbox: { x: 40, y: 4, width: 120, height: 10 },
          pageWidth: 612,
          pageHeight: 792,
        },
        {
          ...horizontal,
          pageIndex: 0,
          bbox: { x: 72, y: 500, width: 580, height: 10 },
          pageWidth: 612,
          pageHeight: 792,
        },
      ],
      { id: 'item_1', envelopeId: 'env_1' },
      new Map([[1, 42]]),
    );

    const expectedVerticalHeight = ((3 * (24 + 2) + 16) / 792) * 100;
    const expectedSingleRowHeight = ((1 * (24 + 2) + 16) / 792) * 100;

    expect(Number(topField.positionY)).toBe(0);
    expect(Number(topField.height)).toBeCloseTo(expectedVerticalHeight, 5);
    expect(Number(bottomField.positionY)).toBeCloseTo(100 - expectedVerticalHeight, 5);
    expect(Number(wideHorizontalField.height)).toBeCloseTo(expectedSingleRowHeight, 5);
    expect(Number(wideHorizontalField.positionX) + Number(wideHorizontalField.width)).toBeCloseTo(100, 5);
  });
});
