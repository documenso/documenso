# External 2FA

## Description

Lets a sender deliver the 2FA code that a recipient needs to complete a document through their own channel, such as SMS.

It consists of the `EXTERNAL_TWO_FACTOR_AUTH` access auth, a code that Documenso creates and checks, and one endpoint per team that receives the code.

An example of a request to the endpoint would be:

"Recipient 789 of envelope_abc needs a code. The code is 123456 and it expires at 10:35."

An example of what the recipient sees would be:

"The sender of this document has sent you a 6-digit verification code."

## Decisions

- Not letting the sender create or check the code. Documenso does both, and the sender only delivers it.
- Not giving out the code through the API. It is only pushed to the endpoint when the recipient asks for it.
- Not treating it as equal to 2FA that Documenso delivers. The audit log and the certificate record it as external.
- Not offering it in the document editor. Only API v2 can set it, and the editor keeps a value that is already set.
- Not requiring both codes when `TWO_FACTOR_AUTH` and `EXTERNAL_TWO_FACTOR_AUTH` are set together. The recipient picks one.
- Not sending a document that needs a code when the team has no endpoint.
- Not falling back to an email code when the endpoint fails. The recipient sees an error instead.
- Not retrying a failed delivery. The recipient waits on the request, the endpoint has 5 seconds, and "Resend code" is the retry.
- Not sending a new code after a wrong one. The recipient has to ask for it, since each send costs the sender a message.
- Not storing or logging the code. The webhook logs keep each delivery and the response of the endpoint, with the code replaced by `[redacted]`.
- Not allowing more than one endpoint per team. Two would send the recipient two messages.
- Not stopping the endpoint from being removed while documents are pending. Their recipients cannot complete until one is set up again.
- Not showing the signing secret after setup, and not rotating it. A new secret means deleting the endpoint and setting it up again.
- Not passing the recipient's IP address or user agent to the endpoint.
- Not supported for the direct recipient of a direct template.
