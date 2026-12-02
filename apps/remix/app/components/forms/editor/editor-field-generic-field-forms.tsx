import {
  FIELD_MAX_LETTER_SPACING,
  FIELD_MAX_LINE_HEIGHT,
  FIELD_MIN_LETTER_SPACING,
  FIELD_MIN_LINE_HEIGHT,
} from '@documenso/lib/types/field-meta';
import { cn } from '@documenso/ui/lib/utils';
import { Checkbox } from '@documenso/ui/primitives/checkbox';
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@documenso/ui/primitives/select';
import { Trans, useLingui } from '@lingui/react/macro';
import { useEffect } from 'react';
import { type Control, useFormContext } from 'react-hook-form';

// Can't seem to get the non-any type to work with correct types.
// Eg Control<{ fontSize?: number } doesn't seem to work when there are required items.
// biome-ignore lint/suspicious/noExplicitAny: See above
type FormControlType = Control<any>;

export const EditorGenericFontSizeField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="fontSize"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Font Size</Trans>
          </FormLabel>
          <FormControl>
            <Input
              data-testid="field-form-fontSize"
              type="number"
              min={8}
              max={96}
              className="bg-background"
              placeholder={t`Field font size`}
              {...field}
              onChange={(e) => {
                field.onChange(Number(e.target.value));
              }}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericTextAlignField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="textAlign"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Text Align</Trans>
          </FormLabel>
          <FormControl>
            <Select {...field} onValueChange={field.onChange}>
              <SelectTrigger data-testid="field-form-textAlign">
                <SelectValue placeholder={t`Select text align`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="left">
                  <Trans>Left</Trans>
                </SelectItem>
                <SelectItem value="center">
                  <Trans>Center</Trans>
                </SelectItem>
                <SelectItem value="right">
                  <Trans>Right</Trans>
                </SelectItem>
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericVerticalAlignField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="verticalAlign"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Vertical Align</Trans>
          </FormLabel>
          <FormControl>
            <Select {...field} onValueChange={field.onChange}>
              <SelectTrigger data-testid="field-form-verticalAlign">
                <SelectValue placeholder={t`Select vertical align`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="top">
                  <Trans>Top</Trans>
                </SelectItem>
                <SelectItem value="middle">
                  <Trans>Middle</Trans>
                </SelectItem>
                <SelectItem value="bottom">
                  <Trans>Bottom</Trans>
                </SelectItem>
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericOverflowField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="overflow"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Text Overflow</Trans>
          </FormLabel>
          <FormControl>
            <Select {...field} onValueChange={field.onChange}>
              <SelectTrigger data-testid="field-form-overflow">
                <SelectValue placeholder={t`Select text overflow`} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">
                  <Trans>Auto</Trans>
                </SelectItem>
                <SelectItem value="horizontal">
                  <Trans>Horizontal</Trans>
                </SelectItem>
                <SelectItem value="vertical">
                  <Trans>Vertical</Trans>
                </SelectItem>
                <SelectItem value="crop">
                  <Trans>Crop</Trans>
                </SelectItem>
              </SelectContent>
            </Select>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericLineHeightField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="lineHeight"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Line Height</Trans>
          </FormLabel>
          <FormControl>
            <Input
              data-testid="field-form-lineHeight"
              type="number"
              min={FIELD_MIN_LINE_HEIGHT}
              max={FIELD_MAX_LINE_HEIGHT}
              className="bg-background"
              placeholder={t`Line height`}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericLetterSpacingField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="letterSpacing"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Letter Spacing</Trans>
          </FormLabel>
          <FormControl>
            <Input
              data-testid="field-form-letterSpacing"
              type="number"
              min={FIELD_MIN_LETTER_SPACING}
              max={FIELD_MAX_LETTER_SPACING}
              className="bg-background"
              placeholder={t`Letter spacing`}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericRequiredField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { watch, setValue } = useFormContext();

  const readOnly = watch('readOnly');

  useEffect(() => {
    if (readOnly) {
      setValue('required', false);
    }
  }, [readOnly]);

  return (
    <FormField
      control={formControl}
      name="required"
      render={({ field }) => (
        <FormItem className={cn('flex items-center space-x-2', className)}>
          <FormControl>
            <div className="flex items-center">
              <Checkbox
                data-testid="field-form-required"
                id="field-required"
                checked={field.value}
                onCheckedChange={field.onChange}
              />

              <label className="ml-2 text-muted-foreground text-sm" htmlFor="field-required">
                <Trans>Required Field</Trans>
              </label>
            </div>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericReadOnlyField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { watch, setValue } = useFormContext();

  const required = watch('required');

  useEffect(() => {
    if (required) {
      setValue('readOnly', false);
    }
  }, [required]);

  return (
    <FormField
      control={formControl}
      name="readOnly"
      render={({ field }) => (
        <FormItem className={cn('flex items-center space-x-2', className)}>
          <FormControl>
            <div className="flex items-center">
              <Checkbox
                data-testid="field-form-readOnly"
                id="field-read-only"
                checked={field.value}
                onCheckedChange={field.onChange}
              />

              <label className="ml-2 text-muted-foreground text-sm" htmlFor="field-read-only">
                <Trans>Read Only</Trans>
              </label>
            </div>
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};

export const EditorGenericLabelField = ({
  formControl,
  className,
}: {
  formControl: FormControlType;
  className?: string;
}) => {
  const { t } = useLingui();

  return (
    <FormField
      control={formControl}
      name="label"
      render={({ field }) => (
        <FormItem className={className}>
          <FormLabel>
            <Trans>Label</Trans>
          </FormLabel>
          <FormControl>
            <Input data-testid="field-form-label" placeholder={t`Field label`} {...field} />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  );
};
