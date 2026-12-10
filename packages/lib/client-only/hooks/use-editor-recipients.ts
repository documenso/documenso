import { IS_INSTANCE_CSC_MODE } from '@documenso/lib/constants/app';
import { DIRECT_TEMPLATE_RECIPIENT_EMAIL } from '@documenso/lib/constants/direct-templates';
import { ZRecipientActionAuthTypesSchema, ZRecipientAuthOptionsSchema } from '@documenso/lib/types/document-auth';
import type { TEditorEnvelope } from '@documenso/lib/types/envelope-editor';
import { ZRecipientIdentifierRequestSchema } from '@documenso/lib/types/recipient';
import {
  type TRecipientIdentifierType,
  ZRecipientIdentifierTypeSchema,
} from '@documenso/lib/types/recipient-identifier';
import { zodResolver } from '@hookform/resolvers/zod';
import { msg } from '@lingui/core/macro';
import { DocumentSigningOrder, EnvelopeType, RecipientRole } from '@prisma/client';
import { useEffect, useId } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { normalizeGroupedSigningOrders } from '../../utils/recipient-groups';
import {
  canRecipientBeModified,
  isCcRecipient,
  isRecipientEmailEqual,
  normalizeRecipientIdentifier,
  sortRecipientsForSigningOrder,
} from '../../utils/recipients';

export const getDefaultEditorRecipientIdentifierType = (allowedTypes: TRecipientIdentifierType[]) =>
  allowedTypes.includes('email') ? 'email' : 'phone';

const LocalRecipientSchema = z
  .object({
    formId: z.string().min(1),
    id: z.number().optional(),
    identifierType: ZRecipientIdentifierTypeSchema,
    identifierValue: z.string(),
    name: z.string(),
    role: z.nativeEnum(RecipientRole),
    signingOrder: z.number().optional(),
    actionAuth: z.array(ZRecipientActionAuthTypesSchema).optional().default([]),
  })
  .transform((recipient) => ({
    ...recipient,
    ...normalizeRecipientIdentifier(recipient),
  }))
  .superRefine((recipient, ctx) => {
    if (!ZRecipientIdentifierRequestSchema.safeParse(recipient).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifierValue'],
        message:
          recipient.identifierType === 'phone'
            ? msg`Enter a mobile number with its country code, e.g. +61 412 345 678`.id
            : msg`Invalid email`.id,
      });

      return;
    }

    if (recipient.identifierType === 'phone' && recipient.role === RecipientRole.CC) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['identifierValue'],
        message: msg`Phone recipients can't receive a copy, since copies are only sent by email`.id,
      });
    }
  });

type TLocalRecipient = z.infer<typeof LocalRecipientSchema>;

/**
 * Backstop validation that mirrors the CSC-mode UI overrides in
 * `EnvelopeEditorProvider`. If anything bypasses the disabled controls (URL
 * tampering, legacy form state, embedded host) the form refuses to submit
 * rather than persisting values the TSP flow can't honour.
 */
export const ZEditorRecipientsFormSchema = z
  .object({
    signers: z.array(LocalRecipientSchema),
    signingOrder: z.nativeEnum(DocumentSigningOrder),
    allowDictateNextSigner: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (!IS_INSTANCE_CSC_MODE()) {
      return;
    }

    if (data.signingOrder !== DocumentSigningOrder.SEQUENTIAL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CSC envelopes must use SEQUENTIAL signing order.',
        path: ['signingOrder'],
      });
    }

    if (data.allowDictateNextSigner) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CSC envelopes do not support next-signer dictation.',
        path: ['allowDictateNextSigner'],
      });
    }

    data.signers.forEach((signer, index) => {
      if (signer.role === RecipientRole.ASSISTANT) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CSC envelopes do not support the assistant role.',
          path: ['signers', index, 'role'],
        });
      }
    });

    const seenSigningOrders = new Set<number>();

    data.signers.forEach((signer, index) => {
      if (signer.role === RecipientRole.CC || typeof signer.signingOrder !== 'number') {
        return;
      }

      if (seenSigningOrders.has(signer.signingOrder)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CSC envelopes do not support recipient signing groups.',
          path: ['signers', index, 'signingOrder'],
        });
      }

      seenSigningOrders.add(signer.signingOrder);
    });
  });

export type TEditorRecipientsFormSchema = z.infer<typeof ZEditorRecipientsFormSchema>;

/**
 * Replaces the signers array while keeping controlled inputs in sync.
 *
 * Rows are rendered with stable `formId` keys (required for drag and drop),
 * so react-hook-form `Controller`s never remount and their leaf
 * subscriptions are NOT re-notified by a root-level array `setValue`. Any
 * value that changes while a signer keeps its index (e.g. a role change)
 * must be leaf-set first so the controlled input actually re-renders.
 */
export const updateEditorSigners = (
  form: UseFormReturn<TEditorRecipientsFormSchema>,
  updatedSigners: TEditorRecipientsFormSchema['signers'],
) => {
  const previousSigners = form.getValues('signers');

  updatedSigners.forEach((signer, index) => {
    const previousSigner = previousSigners[index];

    // Only slot-stable signers need leaf notifications — moved signers get a
    // new field name and re-subscribe with fresh values on their own.
    if (!previousSigner || previousSigner.formId !== signer.formId) {
      return;
    }

    if (previousSigner.role !== signer.role) {
      form.setValue(`signers.${index}.role`, signer.role, { shouldDirty: true });
    }

    if (previousSigner.identifierType !== signer.identifierType) {
      form.setValue(`signers.${index}.identifierType`, signer.identifierType, { shouldDirty: true });
    }

    if (previousSigner.identifierValue !== signer.identifierValue) {
      form.setValue(`signers.${index}.identifierValue`, signer.identifierValue, { shouldDirty: true });
    }

    if (previousSigner.name !== signer.name) {
      form.setValue(`signers.${index}.name`, signer.name, { shouldDirty: true });
    }
  });

  // Fully set signers array to populate the rest of the values.
  form.setValue('signers', updatedSigners, {
    shouldValidate: true,
    shouldDirty: true,
  });
};

type EditorRecipientsProps = {
  envelope: TEditorEnvelope;
};

type ResetFormOptions = {
  recipients?: TEditorEnvelope['recipients'];
  documentMeta?: TEditorEnvelope['documentMeta'];
};

type UseEditorRecipientsResponse = {
  form: UseFormReturn<TEditorRecipientsFormSchema>;
  resetForm: (options?: ResetFormOptions) => void;
};

export const useEditorRecipients = ({ envelope }: EditorRecipientsProps): UseEditorRecipientsResponse => {
  const initialId = useId();

  const generateDefaultValues = (options?: ResetFormOptions) => {
    const { recipients, documentMeta } = options ?? {};

    const sourceRecipients = sortRecipientsForSigningOrder(recipients || envelope.recipients);

    const defaultIdentifierType = getDefaultEditorRecipientIdentifierType(
      documentMeta?.allowedRecipientIdentifiers ?? envelope.documentMeta.allowedRecipientIdentifiers,
    );

    // Locked recipients hold persisted values the server refuses to rewrite.
    // Initialization must never assign or renumber their signing orders —
    // doing so makes the very first autosave submit a "changed" locked
    // recipient, which the server rejects on every subsequent save.
    const isRecipientLocked = (recipientId: number) => {
      if (envelope.type === EnvelopeType.TEMPLATE) {
        return false;
      }

      const persistedRecipient = sourceRecipients.find((recipient) => recipient.id === recipientId);

      if (!persistedRecipient) {
        return false;
      }

      return !canRecipientBeModified(persistedRecipient, envelope.fields);
    };

    // Persisted orders round-trip as-is; `normalizeGroupedSigningOrders`
    // decides whether an unordered recipient can be numbered.
    const formRecipients = sourceRecipients.map((recipient) => ({
      id: recipient.id,
      formId: String(recipient.id),
      name: recipient.name,
      identifierType: recipient.identifierType,
      identifierValue: recipient.identifierValue,
      role: recipient.role,
      signingOrder: isCcRecipient(recipient) ? undefined : (recipient.signingOrder ?? undefined),
      actionAuth: ZRecipientAuthOptionsSchema.parse(recipient.authOptions)?.actionAuth ?? undefined,
    }));

    const signers: TLocalRecipient[] =
      formRecipients.length > 0
        ? normalizeGroupedSigningOrders(formRecipients, (formRecipient) => !isRecipientLocked(formRecipient.id))
        : [
            {
              formId: initialId,
              name: '',
              identifierType: defaultIdentifierType,
              identifierValue: '',
              role: RecipientRole.SIGNER,
              signingOrder: 1,
              actionAuth: [],
            },
          ];

    return {
      signers,
      signingOrder: documentMeta?.signingOrder ?? envelope.documentMeta.signingOrder,
      allowDictateNextSigner: documentMeta?.allowDictateNextSigner ?? envelope.documentMeta.allowDictateNextSigner,
    };
  };

  const form = useForm<TEditorRecipientsFormSchema>({
    defaultValues: generateDefaultValues(),
    resolver: zodResolver(ZEditorRecipientsFormSchema),
    mode: 'onChange', // Used for autosave purposes, maybe can try onBlur instead?
  });

  const resetForm = (options?: ResetFormOptions) => {
    form.reset(generateDefaultValues(options));
  };

  const allowedIdentifierTypes = envelope.documentMeta.allowedRecipientIdentifiers;

  // The document's allowed types can change in the settings dialog without a form reset.
  useEffect(() => {
    const defaultIdentifierType = getDefaultEditorRecipientIdentifierType(allowedIdentifierTypes);

    // The direct link row can't be edited, and its placeholder email is allowed on any document, so
    // switching it to another type would only fail validation and block autosave.
    const shouldResetType = (signer: TLocalRecipient) =>
      !isRecipientEmailEqual(signer, DIRECT_TEMPLATE_RECIPIENT_EMAIL) &&
      !allowedIdentifierTypes.includes(signer.identifierType);

    const signers = form.getValues('signers');

    if (!signers.some(shouldResetType)) {
      return;
    }

    updateEditorSigners(
      form,
      signers.map((signer) =>
        shouldResetType(signer) ? { ...signer, identifierType: defaultIdentifierType } : signer,
      ),
    );
  }, [allowedIdentifierTypes.join(',')]);

  return {
    form,
    resetForm,
  };
};
