/* eslint-disable @typescript-eslint/no-namespace */
import type {
  TAdminRuleActionRuns,
  TAdminRuleContext,
  TAdminRuleDefinition,
  TAdminRuleTrigger,
} from '@documenso/lib/types/admin-rules';
import type { TAdminTagType } from '@documenso/lib/types/admin-tags';

import type { TDataContentMeta } from '@documenso/lib/types/data-content-meta';
import type { TDefaultRecipient } from '@documenso/lib/types/default-recipients';
import type { TDocumentAuthOptions, TRecipientAuthOptions } from '@documenso/lib/types/document-auth';
import type { TDocumentEmailSettings } from '@documenso/lib/types/document-email';
import type { TDocumentFormValues } from '@documenso/lib/types/document-form-values';
import type { TEnvelopeAttachmentType } from '@documenso/lib/types/envelope-attachment';
import type { TEnvelopeContentMeta } from '@documenso/lib/types/envelope-content-meta';
import type { TFieldMetaNotOptionalSchema } from '@documenso/lib/types/field-meta';
import type { TRecipientIdentifierType } from '@documenso/lib/types/recipient-identifier';
import type { TClaimFlags } from '@documenso/lib/types/subscription';

/**
 * Global types for Prisma.Json instances.
 */
declare global {
  namespace PrismaJson {
    type ClaimFlags = TClaimFlags;

    type DocumentFormValues = TDocumentFormValues;
    type DocumentAuthOptions = TDocumentAuthOptions;
    type DocumentEmailSettings = TDocumentEmailSettings;
    type DocumentEmailSettingsNullable = TDocumentEmailSettings | null;

    type RecipientAuthOptions = TRecipientAuthOptions;
    type RecipientIdentifierType = TRecipientIdentifierType;
    type RecipientIdentifierTypes = TRecipientIdentifierType[];

    type FieldMeta = TFieldMetaNotOptionalSchema;
    type EnvelopeContentMeta = TEnvelopeContentMeta;
    type DataContentMeta = TDataContentMeta;

    type EnvelopeAttachmentType = TEnvelopeAttachmentType;

    type DefaultRecipient = TDefaultRecipient;

    type AdminRuleDefinition = TAdminRuleDefinition;
    type AdminRuleContext = TAdminRuleContext;
    type AdminRuleActionRuns = TAdminRuleActionRuns;
    type AdminRuleTrigger = TAdminRuleTrigger;

    type AdminTagType = TAdminTagType;
  }
}
