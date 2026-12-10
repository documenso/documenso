import { updateEnvelopeRecipients } from '@documenso/lib/server-only/recipient/update-envelope-recipients';
import { resolveRecipientIdentifier } from '@documenso/lib/utils/recipients';

import { authenticatedProcedure } from '../../trpc';
import {
  updateEnvelopeRecipientsMeta,
  ZUpdateEnvelopeRecipientsRequestSchema,
  ZUpdateEnvelopeRecipientsResponseSchema,
} from './update-envelope-recipients.types';

export const updateEnvelopeRecipientsRoute = authenticatedProcedure
  .meta(updateEnvelopeRecipientsMeta)
  .input(ZUpdateEnvelopeRecipientsRequestSchema)
  .output(ZUpdateEnvelopeRecipientsResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { user, teamId } = ctx;
    const { envelopeId, data: recipients } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    const { recipients: data } = await updateEnvelopeRecipients({
      userId: user.id,
      teamId,
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      recipients: recipients.map(({ email, identifierType, identifierValue, ...recipient }) =>
        email !== undefined || identifierType !== undefined || identifierValue !== undefined
          ? resolveRecipientIdentifier({ ...recipient, email, identifierType, identifierValue })
          : recipient,
      ),
      requestMetadata: ctx.metadata,
    });

    return {
      data,
    };
  });
