import { validateNumberField } from '@documenso/lib/advanced-fields-validation/validate-number';
import type { TNumberFieldMeta } from '@documenso/lib/types/field-meta';
import { cn } from '@documenso/ui/lib/utils';
import { Button } from '@documenso/ui/primitives/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@documenso/ui/primitives/dialog';
import { Form, FormControl, FormField, FormItem, FormMessage } from '@documenso/ui/primitives/form/form';
import { Input } from '@documenso/ui/primitives/input';
import { zodResolver } from '@hookform/resolvers/zod';
import { Trans, useLingui } from '@lingui/react/macro';
import { createCallable } from 'react-call';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

export type SignFieldNumberDialogProps = {
  fieldMeta: TNumberFieldMeta;
  /**
   * The number currently inserted into the field.
   *
   * When provided, the dialog is prefilled with this number and the user can remove it
   * by either clearing the number or clicking the remove button.
   */
  insertedNumber?: string;
};

export type SignFieldNumberDialogResult = { action: 'save'; number: string } | { action: 'remove' };

export const SignFieldNumberDialog = createCallable<SignFieldNumberDialogProps, SignFieldNumberDialogResult | null>(
  ({ call, fieldMeta, insertedNumber }) => {
    const { t } = useLingui();

    const isInserted = insertedNumber !== undefined;

    // Needs to be inside dialog for translation purposes. Matches on the validator's English
    // error text to pick a translated message, so keep the two in sync.
    const createNumberFieldSchema = (fieldMeta: TNumberFieldMeta) => {
      const { numberFormat, minValue, maxValue } = fieldMeta;

      return z.string().superRefine((value, ctx) => {
        const errors = validateNumberField(value, fieldMeta, true);

        if (errors.length === 0) {
          return;
        }

        const hasError = (text: string) => errors.some((error) => error.includes(text));

        if (hasError('does not match the number format')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: t`Number needs to be formatted as ${numberFormat}`,
          });

          return;
        }

        if (hasError('could be read as')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: t`This number could be read in more than one way. Please write it without a thousands separator.`,
          });

          return;
        }

        if (typeof minValue === 'number' && hasError('is less than the minimum value')) {
          ctx.addIssue({
            code: z.ZodIssueCode.too_small,
            minimum: minValue,
            inclusive: true,
            type: 'number',
          });

          return;
        }

        if (typeof maxValue === 'number' && hasError('is greater than the maximum value')) {
          ctx.addIssue({
            code: z.ZodIssueCode.too_big,
            maximum: maxValue,
            inclusive: true,
            type: 'number',
          });

          return;
        }

        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: t`Please enter a valid number`,
        });
      });
    };

    const numberSchema = createNumberFieldSchema(fieldMeta);

    const ZSignFieldNumberFormSchema = z.object({
      // An inserted number can be cleared, which removes it from the field.
      number: isInserted ? numberSchema.or(z.literal('')) : numberSchema,
    });

    const form = useForm<z.infer<typeof ZSignFieldNumberFormSchema>>({
      resolver: zodResolver(ZSignFieldNumberFormSchema),
      defaultValues: {
        number: insertedNumber,
      },
    });

    const onFormSubmit = ({ number }: z.infer<typeof ZSignFieldNumberFormSchema>) => {
      if (number === '') {
        call.end({ action: 'remove' });
        return;
      }

      call.end({ action: 'save', number: number.trim() });
    };

    return (
      <Dialog open={true} onOpenChange={(value) => (!value ? call.end(null) : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{fieldMeta?.label || <Trans>Enter Number</Trans>}</DialogTitle>

            <DialogDescription className="mt-4">
              <Trans>Please enter a number</Trans>
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onFormSubmit)}>
              <fieldset className="flex h-full flex-col space-y-4" disabled={form.formState.isSubmitting}>
                <FormField
                  control={form.control}
                  name="number"
                  render={({ field, fieldState }) => (
                    <FormItem>
                      <FormControl>
                        <Input
                          placeholder={fieldMeta.placeholder ?? t`Enter your number here`}
                          className={cn('w-full rounded-md', {
                            'border-2 border-red-300 text-left ring-2 ring-red-200 ring-offset-2 ring-offset-red-200 focus-visible:border-red-400 focus-visible:ring-4 focus-visible:ring-red-200 focus-visible:ring-offset-2 focus-visible:ring-offset-red-200':
                              fieldState.error,
                          })}
                          {...field}
                        />
                      </FormControl>

                      {(fieldState.error !== undefined || isInserted) && (
                        <div className="flex items-center gap-x-4 text-sm">
                          <FormMessage className="text-sm" />

                          {isInserted && (
                            <Button
                              type="button"
                              variant="link"
                              className="ml-auto h-auto p-0 text-destructive"
                              onClick={() => call.end({ action: 'remove' })}
                            >
                              <Trans>Remove</Trans>
                            </Button>
                          )}
                        </div>
                      )}
                    </FormItem>
                  )}
                />

                <DialogFooter>
                  <Button type="button" variant="secondary" onClick={() => call.end(null)}>
                    <Trans>Cancel</Trans>
                  </Button>

                  <Button type="submit">{isInserted ? <Trans>Save</Trans> : <Trans>Enter</Trans>}</Button>
                </DialogFooter>
              </fieldset>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    );
  },
);
