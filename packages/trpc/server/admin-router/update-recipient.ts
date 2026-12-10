import { updateRecipient } from '@documenso/lib/server-only/admin/update-recipient';
import { resolveRecipientIdentifier } from '@documenso/lib/utils/recipients';

import { adminProcedure } from '../trpc';
import { ZUpdateRecipientRequestSchema, ZUpdateRecipientResponseSchema } from './update-recipient.types';

export const updateRecipientRoute = adminProcedure
  .input(ZUpdateRecipientRequestSchema)
  .output(ZUpdateRecipientResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { id, name, identifierType, identifierValue, role } = input;

    ctx.logger.info({
      input: {
        id,
      },
    });

    const identifier =
      identifierType !== undefined || identifierValue !== undefined
        ? resolveRecipientIdentifier({ identifierType, identifierValue })
        : {};

    await updateRecipient({ id, name, ...identifier, role });
  });
