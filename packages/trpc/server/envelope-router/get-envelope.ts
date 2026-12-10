import { getEnvelopeById } from '@documenso/lib/server-only/envelope/get-envelope-by-id';
import { mapRecipientWithEmail } from '@documenso/lib/utils/recipients';

import { authenticatedProcedure } from '../trpc';
import { getEnvelopeMeta, ZGetEnvelopeRequestSchema, ZGetEnvelopeResponseSchema } from './get-envelope.types';

export const getEnvelopeRoute = authenticatedProcedure
  .meta(getEnvelopeMeta)
  .input(ZGetEnvelopeRequestSchema)
  .output(ZGetEnvelopeResponseSchema)
  .query(async ({ input, ctx }) => {
    const { teamId, user } = ctx;
    const { envelopeId } = input;

    ctx.logger.info({
      input: {
        envelopeId,
      },
    });

    const envelope = await getEnvelopeById({
      userId: user.id,
      teamId,
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      type: null,
    });

    return {
      ...envelope,
      recipients: envelope.recipients.map(mapRecipientWithEmail),
    };
  });
