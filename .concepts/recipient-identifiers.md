# Recipient Identifiers

## Description

Lets a recipient be identified by a mobile number instead of an email.

Each recipient has an identifier type (email or phone) and an identifier value. Organisations, teams and documents each set which types they allow.

An example of an identifier would be:

"identifierType: 'phone', identifierValue: '+61412345678'"

An example of an allowed identifiers setting would be:

"Email, Phone"

## Decisions

- Not sending SMS or verifying phone numbers. Phone recipients aren't notified, so the sender shares their signing link.
- Not allowing phone recipients on V1 envelopes, or creating them through API V1 or the deprecated API V2 routes. Those routes still work on documents with phone recipients, but reject giving a phone recipient an email.
- Not removing `email` from any API response or webhook, including API V1. `email` is empty for phone recipients, next to the new `identifierType` and `identifierValue`.
- Not rejecting an API request or embed that sends both `email` and `identifierType`/`identifierValue`. The identifier fields are used and `email` is ignored, and embeds use `lockIdentifier` over `lockEmail` the same way.
- Not nesting the identifier in API shapes. Requests, responses, webhooks and embed options use flat `identifierType` and `identifierValue`, like the database columns.
- Not allowing recipient authentication on a document with a phone recipient. Any document-level or recipient-level auth blocks every phone recipient, and `EXPLICIT_NONE` doesn't exempt one.
- Not allowing phone recipients as CC recipients, in bulk send or as team default recipients.
- Not treating the allowed identifiers setting as a default only. A document rejects recipients whose type it doesn't allow, and a type can't be removed while recipients still use it.
- Not detecting email or phone from what's typed. Each recipient's type is chosen explicitly, and there's no "Auto" option in the settings or the editor.
- Not checking that a number is in use or can receive SMS. Numbers must be in E.164 format, with a country code, and in a mobile range. US and Canadian landlines pass too, because they can't be told apart from mobiles.
- Not requiring a phone number before sending. Like a blank email recipient, a blank phone recipient enters their mobile number when completing signing.
- Not linking phone recipients to accounts. They never appear in an inbox, can't claim an account or get a share link, and download the completed document instead of being emailed it.
- Not notifying a dictated phone next signer. Only the owner can share their signing link, and the owner's "recipient signed" email says so.
- Not preventing duplicate identifiers in a document.
- Not masking phone numbers. They're shown wherever emails are, including to co-signers and on the signing certificate.
- Not changing the certificate's "Authentication Level" wording for phone recipients, pending a legal review.
