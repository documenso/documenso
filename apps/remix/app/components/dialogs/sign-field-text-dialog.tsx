import type { TTextFieldMeta } from '@documenso/lib/types/field-meta';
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
import { Textarea } from '@documenso/ui/primitives/textarea';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg } from '@lingui/core/macro';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { createCallable } from 'react-call';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

const ZSignFieldTextFormSchema = z.object({
  text: z.string().refine((text) => text.trim().length > 0, { message: msg`Text is required`.id }),
});

// Inserted text can be cleared, which removes it from the field.
const ZSignFieldTextEditFormSchema = z.object({
  text: z.string(),
});

type TSignFieldTextFormSchema = z.infer<typeof ZSignFieldTextFormSchema>;

export type SignFieldTextDialogProps = {
  fieldMeta?: TTextFieldMeta;
  /**
   * The text currently inserted into the field.
   *
   * When provided, the dialog is prefilled with this text and the user can remove it
   * by either clearing the text or clicking the remove button.
   */
  insertedText?: string;
};

export type SignFieldTextDialogResult = { action: 'save'; text: string } | { action: 'remove' };

export const SignFieldTextDialog = createCallable<SignFieldTextDialogProps, SignFieldTextDialogResult | null>(
  ({ call, fieldMeta, insertedText }) => {
    const { t } = useLingui();

    const isInserted = insertedText !== undefined;

    const form = useForm<TSignFieldTextFormSchema>({
      resolver: zodResolver(isInserted ? ZSignFieldTextEditFormSchema : ZSignFieldTextFormSchema),
      defaultValues: {
        text: insertedText ?? '',
      },
    });

    const onFormSubmit = ({ text }: TSignFieldTextFormSchema) => {
      if (isInserted && text.trim().length === 0) {
        call.end({ action: 'remove' });
        return;
      }

      call.end({ action: 'save', text });
    };

    return (
      <Dialog open={true} onOpenChange={(value) => (!value ? call.end(null) : null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{fieldMeta?.label || <Trans>Enter Text</Trans>}</DialogTitle>

            <DialogDescription className="mt-4">
              <Trans>Please enter a value</Trans>
            </DialogDescription>
          </DialogHeader>

          <Form {...form}>
            <form onSubmit={form.handleSubmit(onFormSubmit)}>
              <fieldset className="flex h-full flex-col space-y-4" disabled={form.formState.isSubmitting}>
                <FormField
                  control={form.control}
                  name="text"
                  render={({ field, fieldState }) => (
                    <FormItem>
                      <FormControl>
                        <Textarea
                          id="custom-text"
                          placeholder={fieldMeta?.placeholder ?? t`Enter your text here`}
                          className={cn('w-full rounded-md', {
                            'border-2 border-red-300 text-left ring-2 ring-red-200 ring-offset-2 ring-offset-red-200 focus-visible:border-red-400 focus-visible:ring-4 focus-visible:ring-red-200 focus-visible:ring-offset-2 focus-visible:ring-offset-red-200':
                              fieldState.error,
                          })}
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                      {fieldMeta?.characterLimit !== undefined &&
                        fieldMeta?.characterLimit > 0 &&
                        !fieldState.error && (
                          <div className="text-muted-foreground text-sm">
                            <Plural
                              value={fieldMeta?.characterLimit - (field.value?.length ?? 0)}
                              one="# character remaining"
                              other="# characters remaining"
                            />
                          </div>
                        )}
                    </FormItem>
                  )}
                />

                <DialogFooter>
                  {isInserted && (
                    <Button
                      type="button"
                      variant="destructive"
                      className="mr-auto w-full sm:w-auto"
                      onClick={() => call.end({ action: 'remove' })}
                    >
                      <Trans>Remove</Trans>
                    </Button>
                  )}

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
