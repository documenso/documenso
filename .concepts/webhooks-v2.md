# Webhooks V2

## Description

A second webhook format that sends signed requests, following the Standard Webhooks specification.

It consists of a `version` on each webhook, a generated signing secret, three signature headers and a body of `id`, `type`, `timestamp` and `data`.

An example of an event type would be:

"recipient.external_2fa_requested"

## Decisions

- Not changing version 1 webhooks. Their payload, secret header and events stay as they are.
- Not moving the document and template events to version 2 yet. Its only event is the external 2FA code request.
- Not queueing or retrying version 2 requests yet. The only event is sent while a person waits for the answer.
- Not showing a version choice in the Create Webhook dialog. The dialog only creates version 1 webhooks, and the one version 2 endpoint is set up from the "External 2FA codes" card on the Webhooks page.
- Not building a general screen for version 2 endpoints until version 2 carries document events. A full page for adding endpoints is meant to replace the dialog then.
- Not storing fields that hold a credential. The webhook logs keep each version 2 request with those fields replaced by `[redacted]`.
- Not giving a webhook version its own route. The logs of every webhook live at `/settings/webhooks/:id`, and the page adapts to the version.
- Not resending version 2 requests from the webhook logs, since the stored request has its credentials removed.
- Not storing more than 64 KB of a response body, for both versions. A response that does not finish within the timeout is cut off too.
- Not moving version 1 into the `Webhook` class yet. It only handles version 2 webhooks, and `sendSync` is its only way to send until requests can be queued.
- Not letting the sender choose the signing secret. Documenso generates it.
- Not sending to HTTP URLs. Hosts in `NEXT_PRIVATE_WEBHOOK_SSRF_BYPASS_HOSTS` are the exception, for self-hosters.
- Not following redirects. Only a 2xx response counts as delivered.
- Not putting a recipient's signing token in a version 2 payload.
- Not changing a released event type in a breaking way. Fields can be added, and anything else needs a new event type.
- Not nesting event types deeper than `<resource>.<event>`. The event part uses underscores, as in `recipient.external_2fa_requested`, so a new event never needs a third level.
