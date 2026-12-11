import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { FIELD_META_DEFAULT_VALUES } from '@documenso/lib/types/field-meta';
import { nanoid } from '@documenso/lib/universal/id';
import { canRecipientFieldsBeModified } from '@documenso/lib/utils/recipients';
import { SignatureIcon } from '@documenso/ui/icons/signature';
import { getRecipientColorStyles } from '@documenso/ui/lib/recipient-colors';
import { cn } from '@documenso/ui/lib/utils';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { FieldType } from '@prisma/client';
import {
  CalendarIcon,
  CheckSquareIcon,
  ContactIcon,
  DiscIcon,
  HashIcon,
  ListIcon,
  MailIcon,
  TextIcon,
  UserIcon,
} from 'lucide-react';
import { useMemo } from 'react';

import { EnvelopeEditorPaletteButton, type PlacementLocation } from './envelope-editor-item-placement';

export const fieldButtonList = [
  {
    type: FieldType.SIGNATURE,
    icon: SignatureIcon,
    name: msg`Signature`,
    className: 'font-signature text-lg',
  },
  {
    type: FieldType.EMAIL,
    icon: MailIcon,
    name: msg`Email`,
  },
  {
    type: FieldType.NAME,
    icon: UserIcon,
    name: msg`Name`,
  },
  {
    type: FieldType.INITIALS,
    icon: ContactIcon,
    name: msg`Initials`,
  },
  {
    type: FieldType.DATE,
    icon: CalendarIcon,
    name: msg`Date`,
  },
  {
    type: FieldType.TEXT,
    icon: TextIcon,
    name: msg`Text`,
  },
  {
    type: FieldType.NUMBER,
    icon: HashIcon,
    name: msg`Number`,
  },
  {
    type: FieldType.RADIO,
    icon: DiscIcon,
    name: msg`Radio`,
  },
  {
    type: FieldType.CHECKBOX,
    icon: CheckSquareIcon,
    name: msg`Checkbox`,
  },
  {
    type: FieldType.DROPDOWN,
    icon: ListIcon,
    name: msg`Dropdown`,
  },
];

export type FieldDragDropItem = (typeof fieldButtonList)[number];

type EnvelopeEditorFieldDragDropProps = {
  selectedRecipientId: number | null;
  selectedField: FieldType | null;
  onFieldSelect: (field: FieldDragDropItem) => void;
  onPick: () => void;
};

export const EnvelopeEditorFieldDragDrop = ({
  selectedRecipientId,
  selectedField,
  onFieldSelect,
  onPick,
}: EnvelopeEditorFieldDragDropProps) => {
  const { envelope, isTemplate, getRecipientColorKey } = useCurrentEnvelopeEditor();
  const { t } = useLingui();

  const isFieldsDisabled = useMemo(() => {
    const selectedSigner = envelope.recipients.find((recipient) => recipient.id === selectedRecipientId);
    const fields = envelope.fields;

    if (!selectedSigner) {
      return true;
    }

    // Allow fields to be modified for templates regardless of anything.
    if (isTemplate) {
      return false;
    }

    return !canRecipientFieldsBeModified(selectedSigner, fields);
  }, [selectedRecipientId, envelope.recipients, envelope.fields, isTemplate]);

  const selectedRecipientStyles = useMemo(
    () => getRecipientColorStyles(getRecipientColorKey(selectedRecipientId ?? -1)),
    [selectedRecipientId, getRecipientColorKey],
  );

  return (
    <div className="grid grid-cols-2 gap-x-2 gap-y-2.5">
      {fieldButtonList.map((field) => (
        <EnvelopeEditorPaletteButton
          key={field.type}
          disabled={isFieldsDisabled}
          isSelected={selectedField === field.type}
          onSelect={() => onFieldSelect(field)}
          onPick={onPick}
          className={selectedRecipientStyles.fieldButton}
        >
          <p
            className={cn(
              'flex items-center justify-center gap-x-1.5 font-normal font-noto text-muted-foreground text-sm group-data-[selected]:text-foreground',
              field.className,
              selectedRecipientStyles.fieldButtonText,
            )}
          >
            {field.type !== FieldType.SIGNATURE && <field.icon className="h-4 w-4" />}
            {t(field.name)}
          </p>
        </EnvelopeEditorPaletteButton>
      ))}
    </div>
  );
};

type CreatePlacedFieldOptions = PlacementLocation & {
  envelopeItemId: string;
  recipientId: number;
  type: FieldType;
};

export const createPlacedField = ({
  envelopeItemId,
  recipientId,
  type,
  page,
  positionX,
  positionY,
  width,
  height,
}: CreatePlacedFieldOptions) => ({
  formId: nanoid(12),
  envelopeItemId,
  type,
  page,
  positionX,
  positionY,
  width,
  height,
  recipientId,
  fieldMeta: structuredClone(FIELD_META_DEFAULT_VALUES[type]),
});
