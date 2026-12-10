# Recipient identifiers: issues to review

Found during the refactor pass on `feat/add-recipient-identifier`, compared with `main` (`b5d70eefb`). None of these was
changed, because each fix changes behaviour. Line numbers are from the current working tree.

## Bugs

### 1. The owner isn't asked to share the link with a blank, unnamed phone signer

When the next signer is a phone recipient with no name and no number yet, the owner's "recipient signed" email drops the
paragraph that asks them to share the signing link. With two such signers it reads "Next to sign: , .".

- `packages/lib/jobs/definitions/emails/send-recipient-signed-email.handler.ts:98-112` builds the list from
  `recipient.name || recipient.identifierValue`, which is `''` for these signers.
- `packages/email/template-components/template-document-recipient-signed.tsx:52` hides the paragraph when the list is
  empty.
- Fix: fall back to a label, for example "Recipient 2" (by signing order).

### 2. A phone assistant's prefills show "N/A" in the audit log

`DOCUMENT_FIELD_PREFILLED` records the assistant who prefilled the field, but the type is missing from
`RECIPIENT_ACTOR_AUDIT_LOG_TYPES`. A phone assistant's actor email is `''`, so the logs tables and the audit-log PDF show
"N/A" (or only the name) and "Field prefilled by assistant". Their other rows show the phone number.

- `packages/lib/utils/document-audit-logs.ts:378`
- Fix: add `DOCUMENT_AUDIT_LOG_TYPE.DOCUMENT_FIELD_PREFILLED` to the list.

### 3. A direct-template submission can create a document that is never sent

A template that allows only phone recipients can still hold a blank email placeholder recipient. This is only possible
through the API, because `set` and `create-many` skip placeholders when they check identifiers. Submitting the direct
link then:

1. creates the document and records the direct recipient's signature;
2. calls `sendDocument`, which rejects the placeholder;
3. only logs the error: no links are issued, the document isn't sealed, and no `DOCUMENT_SIGNED` webhook fires.

- `packages/lib/server-only/template/create-document-from-direct-template.ts:597` (the up-front check skips
  placeholders), `:1107` (send), `:1136` (the catch only logs)
- `packages/lib/server-only/document/send-document.ts:242-253` (the send-time placeholder rule)
- Fix: apply the send-time placeholder rule in the up-front check, or reject email placeholders on templates that don't
  allow email.

### 4. Expired links for phone recipients can't be renewed from the UI

The redistribute dialog hides phone recipients. It is the only UI path to `resendDocument`, and that is the only place
besides the first send that renews `expiresAt`. The server would renew a phone recipient's link through the API.

- `apps/remix/app/components/dialogs/envelope-redistribute-dialog.tsx:52`
- Fix: let the dialog renew phone recipients' links without emailing them, or add a "renew link" action to the
  copy-links dialog.

### 5. A phone-only direct template with recipient auth can't be completed

If a direct template allows only phone recipients and has recipient auth, `signerIdentifierTypes` is empty. The completion
dialog then asks for a phone number, and the server rejects it because recipient auth needs an email. The editor blocks
auth only when a non-placeholder phone recipient exists, so this setup can be saved.

- `apps/remix/app/components/general/document-signing/envelope-signing-provider.tsx:201`
- `apps/remix/app/components/general/envelope-editor/envelope-editor-settings-dialog.tsx:199`
- Fix: block recipient auth when the document allows only phone recipients.

### 6. Send can drop a row change held back by the phone/auth conflict

While autosave is held because a phone recipient conflicts with recipient auth, `envelope.recipients` keeps the last
saved state. The Send dialog checks and sends that state, so the unsaved row change is dropped without a warning. Main
has the same gap for rows that fail validation; this adds a new way to reach it.

- `apps/remix/app/components/general/envelope-editor/envelope-editor-recipient-form.tsx:193`, `:400`

### 7. Raised earlier, still open

- The allowed-types `useEffect` in `packages/lib/client-only/hooks/use-editor-recipients.ts:274` relies on the
  recipient form's autosave, turns `recipient.N@documenso.com` placeholder rows into invalid phone rows, and can switch
  locked rows.
- `allowedRecipientIdentifiers` can still be changed on a sent document.

## Behaviour changes to confirm

1. **Email changes are logged as `IDENTIFIER` diffs.** `RECIPIENT_UPDATED` records an email change as
   `{ type: 'IDENTIFIER' }` instead of `EMAIL`. API clients that read `EMAIL` diffs from the audit-log endpoint stop
   seeing email changes.
   - `packages/lib/utils/document-audit-logs.ts:150`
   - `packages/lib/server-only/document/complete-document-with-token.ts:384`, `:527`
   - `packages/lib/server-only/template/create-document-from-direct-template.ts:1045`
2. **Identifier errors don't say which recipient failed.** `resolveRecipientIdentifier` throws
   `identifierValue: <message>`, while main's zod errors had a path such as `data.2.email`. This affects
   `/envelope/create`, `/envelope/use`, `/envelope/recipient/create-many` and `/envelope/recipient/update-many`.
   - `packages/lib/utils/recipients.ts:399`
3. **One message, two error codes.** "…is not identified by an email, use the envelope API to update it" is
   `INVALID_BODY` in one place and `INVALID_REQUEST` in the other. Both return 400.
   - `packages/lib/server-only/recipient/update-envelope-recipients.ts:183` (`INVALID_BODY`)
   - `packages/lib/server-only/template/create-document-from-template.ts:432` (`INVALID_REQUEST`)
4. **Blank-email recipients are treated like phone recipients when sending.** Every recipient that fails
   `isRecipientEmailValidForSending` gets `DOCUMENT_RECIPIENT_LINK_ISSUED` and no reminder. Main logged `EMAIL_SENT` and
   scheduled a reminder for them. Only the phone case is tested.
   - `packages/lib/jobs/definitions/emails/send-signing-email.handler.ts:132`, `:262`, `:325`
5. **The owner's hint covers only phone next signers.** The "recipient signed" email lists next signers with
   `identifierType === 'phone'`, so blank-email next signers, who aren't emailed either, aren't mentioned. The owner also
   gets no hint when they are the signer, for documents created from a direct template, or when "recipient signed" emails
   are turned off.
   - `packages/lib/jobs/definitions/emails/send-recipient-signed-email.handler.ts:100`
6. **The rejection email shows the address of unnamed email recipients.** It now uses
   `recipient.name || recipient.identifierValue`; main showed only the name, which was blank.
   - `packages/lib/jobs/definitions/emails/send-rejection-emails.handler.ts:185`, `:207`
7. **The Download button appears without a reload.** The completion page takes the status from polling, so every
   recipient, not only phone recipients, sees Download as soon as the document completes. On main this needed a reload.
   - `apps/remix/app/routes/_recipient+/sign.$token+/complete.tsx:158`
8. **Resend counts recipients it doesn't email.** It reserves email quota for every recipient passed to it, including
   phone recipients sent through the API, and still fires `DOCUMENT_REMINDER_SENT`. Main already over-counted CC and
   invalid-email recipients.
   - `packages/lib/server-only/document/resend-document.ts:233`, `:375`
9. **API V1 errors.**
   - `PATCH /api/v1/documents/:id/recipients/:recipientId` with an email for a phone recipient returns 401, because of
     main's `.catch(null)` (`packages/api/v1/implementation.ts:1278`) and the middleware's catch-all.
   - `POST /api/v1/documents/:id/recipients` on a document that allows only phone recipients returns 500 "An error has
     occured while creating the recipient" (`:1211`).
   - `createDocumentFromTemplate` now maps errors through `toRestAPIError` (`:820`). A 429 stays a 429, but other errors
     that returned 401 now return 400, 404 or 500.
10. **Gaps in audit-log identity.**
    - A phone recipient who uses a direct template has no actor on `DOCUMENT_CREATED`; the number is only in
      `data.source.directRecipientIdentifierValue`
      (`packages/lib/server-only/template/create-document-from-direct-template.ts:896`).
    - `DOCUMENT_FIELD_UNINSERTED` by a phone recipient carries no identity
      (`packages/lib/server-only/field/remove-signed-field-with-token.ts:99`,
      `packages/trpc/server/envelope-router/sign-envelope-field.ts:219`, `:359`).
    - Switching a blank recipient from Email to Phone logs `{ type: 'IDENTIFIER', from: '', to: '' }`.
11. **The editor sends an extra suggestions request.** After typing in an email row and then in a phone row, the
    debounced query is sent again straight away with the phone type: one wasted request each time.
    - `apps/remix/app/components/general/envelope-editor/recipient-step-list.tsx:62-70`

## UI gaps

1. **Certificates say "Authentication Level: Email" for phone recipients without auth**, although they were never
   emailed.
   - `packages/lib/server-only/pdf/generate-certificate-pdf.ts:118`
   - `apps/remix/app/routes/_internal+/[__htmltopdf]+/certificate.tsx:166`
2. **Phone recipients' avatars show "+"**, the first character of an E.164 number.
   - `apps/remix/app/components/general/document/document-page-view-recipients.tsx:88`
   - `apps/remix/app/components/general/template/template-page-view-recipients.tsx:58`
   - `apps/remix/app/components/general/document/document-recipient-link-copy-dialog.tsx:97`
   - `recipientAbbreviation` (`packages/lib/utils/recipient-formatter.ts:28`) does the same for unnamed phone recipients,
     in the stacked avatars and the redistribute dialog.
3. **Blank recipients have no label on the document and template pages.** Both pages show only `identifierValue`; the
   copy-links dialog falls back to the name. The send dialog takes senders to the document page
   (`?action=copy-links`) to copy phone recipients' links.
   - `apps/remix/app/components/general/document/document-page-view-recipients.tsx:89`
   - `apps/remix/app/components/general/template/template-page-view-recipients.tsx:64`
4. **"Use template" ignores phone recipients when sending by email.** There is no "phone recipients won't be notified"
   warning and no redirect to the signing links; it redirects only when distribution is set to none. The send dialog
   does both.
   - `apps/remix/app/components/dialogs/template-use-dialog.tsx:268`
   - compare `apps/remix/app/components/dialogs/envelope-distribute-dialog.tsx:262`
5. **The admin recipients table header still says "Email"**, although the column also shows phone numbers.
   - `apps/remix/app/components/tables/admin-document-recipients-table.tsx:41`
6. **Admin recipient edit marks Name as required**, but the schema allows an empty name.
   - `apps/remix/app/components/tables/admin-document-recipient-item-table.tsx:205`
7. **Embedders can't hide "Allowed Recipient Identifiers"** in the editor settings. Language, signature types, date
   format and timezone each have an `allowConfigure…` flag in `ZEnvelopeEditorSettingsSchema`; this field has none.
   - `apps/remix/app/components/general/envelope-editor/envelope-editor-settings-dialog.tsx:503`
   - `packages/lib/types/envelope-editor.ts`
8. **New UI strings aren't extracted yet**, so in development some messages show as translation ids.
