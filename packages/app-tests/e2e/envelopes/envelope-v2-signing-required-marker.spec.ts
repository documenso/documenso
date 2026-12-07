import { expect, test } from '@playwright/test';
import { FieldType } from '@prisma/client';

import { apiSeedPendingDocument } from '../fixtures/api-seeds';
import { expectFieldsRemaining, openSigningPage } from '../fixtures/envelope-signing';
import { clickKonvaFieldOption, hasKonvaFieldRequiredMarker } from '../fixtures/konva';

const FIELD_SIZE = { width: 20, height: 5 };

const CHECKBOX_GROUP_META = {
  type: 'checkbox',
  required: true,
  validationRule: 'Select at least',
  validationLength: 2,
};

const option = (id: number, value: string) => ({ id, checked: false, value });

test.describe('V2 envelope signing required field marker', () => {
  test('marks each remaining field with an asterisk', async ({ page, request }) => {
    const { envelope, distributeResult } = await apiSeedPendingDocument(request, {
      recipients: [{ email: 'signer-required-marker@test.documenso.com', name: 'Marker Signer' }],
      fieldsPerRecipient: [
        [
          {
            type: FieldType.SIGNATURE,
            page: 1,
            positionX: 60,
            positionY: 5,
            ...FIELD_SIZE,
            externalId: 'signature',
          },
          {
            type: FieldType.TEXT,
            page: 1,
            positionX: 5,
            positionY: 5,
            ...FIELD_SIZE,
            externalId: 'text-optional',
            fieldMeta: { type: 'text', required: false },
          },
          {
            type: FieldType.CHECKBOX,
            page: 1,
            positionX: 5,
            positionY: 20,
            ...FIELD_SIZE,
            groupId: 'grp_checkbox',
            externalId: 'checkbox-a',
            fieldMeta: { ...CHECKBOX_GROUP_META, values: [option(1, 'A1'), option(2, 'A2')] },
          },
          {
            type: FieldType.CHECKBOX,
            page: 1,
            positionX: 5,
            positionY: 35,
            ...FIELD_SIZE,
            groupId: 'grp_checkbox',
            externalId: 'checkbox-b',
            fieldMeta: { ...CHECKBOX_GROUP_META, values: [option(1, 'B1'), option(2, 'B2')] },
          },
        ],
      ],
    });

    const { token } = distributeResult.recipients[0];

    const findField = (externalId: string) => {
      const field = envelope.fields.find((field) => field.externalId === externalId);

      if (!field) {
        throw new Error(`Field with external ID ${externalId} not found`);
      }

      return field;
    };

    const signature = findField('signature');
    const textOptional = findField('text-optional');
    const checkboxA = findField('checkbox-a');
    const checkboxB = findField('checkbox-b');

    await openSigningPage(page, `/sign/${token}`);

    await expectFieldsRemaining(page, 3);
    expect(await hasKonvaFieldRequiredMarker(page, 1, signature.id)).toBe(true);
    expect(await hasKonvaFieldRequiredMarker(page, 1, checkboxA.id)).toBe(true);
    expect(await hasKonvaFieldRequiredMarker(page, 1, checkboxB.id)).toBe(true);
    expect(await hasKonvaFieldRequiredMarker(page, 1, textOptional.id)).toBe(false);

    // One tick leaves the group below its rule, so only the field without a selection remains.
    await clickKonvaFieldOption(page, 1, checkboxA.id, { type: 'checkbox', index: 0 });

    await expectFieldsRemaining(page, 2);
    await expect.poll(() => hasKonvaFieldRequiredMarker(page, 1, checkboxA.id)).toBe(false);
    expect(await hasKonvaFieldRequiredMarker(page, 1, checkboxB.id)).toBe(true);

    // The second tick satisfies the rule. The value of the other field does not change, but
    // its marker must still go.
    await clickKonvaFieldOption(page, 1, checkboxA.id, { type: 'checkbox', index: 1 });

    await expectFieldsRemaining(page, 1);
    await expect.poll(() => hasKonvaFieldRequiredMarker(page, 1, checkboxB.id)).toBe(false);
    expect(await hasKonvaFieldRequiredMarker(page, 1, signature.id)).toBe(true);
  });
});
