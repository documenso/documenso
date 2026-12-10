-- AlterTable
-- Recipients can be identified by an email or a phone number. Renaming the email column keeps its
-- indexes and doesn't rewrite the table, and every existing recipient is an email recipient.
ALTER TABLE "Recipient" RENAME COLUMN "email" TO "identifierValue";
ALTER TABLE "Recipient" ADD COLUMN "identifierType" TEXT NOT NULL DEFAULT 'email';

-- New recipients must always be given a type.
ALTER TABLE "Recipient" ALTER COLUMN "identifierType" DROP DEFAULT;

-- RenameIndex
ALTER INDEX "Recipient_email_idx" RENAME TO "Recipient_identifierValue_idx";

-- RenameIndex
ALTER INDEX "Recipient_email_documentDeletedAt_envelopeId_idx" RENAME TO "Recipient_identifierValue_documentDeletedAt_envelopeId_idx";

-- RenameIndex
ALTER INDEX "Recipient_email_envelopeId_idx" RENAME TO "Recipient_identifierValue_envelopeId_idx";

-- RenameIndex
ALTER INDEX "Recipient_email_signingStatus_envelopeId_role_idx" RENAME TO "Recipient_identifierValue_signingStatus_envelopeId_role_idx";

-- RenameIndex
ALTER INDEX "Recipient_email_trgm_idx" RENAME TO "Recipient_identifierValue_trgm_idx";

-- AlterTable
-- Existing organisations and documents only allow email recipients. The column default then
-- switches to both, which is what new organisations and documents get.
ALTER TABLE "OrganisationGlobalSettings" ADD COLUMN "allowedRecipientIdentifiers" TEXT[] DEFAULT ARRAY['email']::TEXT[];
ALTER TABLE "OrganisationGlobalSettings" ALTER COLUMN "allowedRecipientIdentifiers" SET DEFAULT ARRAY['email', 'phone']::TEXT[];

-- AlterTable
ALTER TABLE "DocumentMeta" ADD COLUMN "allowedRecipientIdentifiers" TEXT[] DEFAULT ARRAY['email']::TEXT[];
ALTER TABLE "DocumentMeta" ALTER COLUMN "allowedRecipientIdentifiers" SET DEFAULT ARRAY['email', 'phone']::TEXT[];

-- AlterTable
-- Existing teams inherit from their organisation.
ALTER TABLE "TeamGlobalSettings" ADD COLUMN "allowedRecipientIdentifiers" JSONB;
