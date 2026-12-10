import { getEnvelopesByIds } from '@documenso/lib/server-only/envelope/get-envelopes-by-ids';
import { mapRecipientWithEmail } from '@documenso/lib/utils/recipients';

import { authenticatedProcedure } from '../trpc';
import {
  getEnvelopesByIdsMeta,
  ZGetEnvelopesByIdsRequestSchema,
  ZGetEnvelopesByIdsResponseSchema,
} from './get-envelopes-by-ids.types';

export const getEnvelopesByIdsRoute = authenticatedProcedure
  .meta(getEnvelopesByIdsMeta)
  .input(ZGetEnvelopesByIdsRequestSchema)
  .output(ZGetEnvelopesByIdsResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { teamId, user } = ctx;
    const { ids } = input;

    ctx.logger.info({
      input: {
        ids,
      },
    });

    const envelopes = await getEnvelopesByIds({
      ids,
      userId: user.id,
      teamId,
      type: null,
    });

    return {
      data: envelopes.map((envelope) => ({
        ...envelope,
        recipients: envelope.recipients.map(mapRecipientWithEmail),
      })),
    };
  });
