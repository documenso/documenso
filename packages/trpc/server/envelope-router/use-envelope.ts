import { getServerLimits } from '@documenso/ee/server-only/limits/server';
import { AppError, AppErrorCode } from '@documenso/lib/errors/app-error';
import { sendDocument } from '@documenso/lib/server-only/document/send-document';
import { getEnvelopeById } from '@documenso/lib/server-only/envelope/get-envelope-by-id';
import { createDocumentFromTemplate } from '@documenso/lib/server-only/template/create-document-from-template';
import { putNormalizedPdfFileServerSide } from '@documenso/lib/universal/upload/put-file.server';
import { removePdfExtension } from '@documenso/lib/utils/envelope';
import { formatSigningLink } from '@documenso/lib/utils/recipients';
import { EnvelopeType } from '@prisma/client';
import { match, P } from 'ts-pattern';

import { ZDocumentTitleSchema } from '../document-router/schema';
import { authenticatedProcedure } from '../trpc';
import { useEnvelopeMeta, ZUseEnvelopeRequestSchema, ZUseEnvelopeResponseSchema } from './use-envelope.types';

export const useEnvelopeRoute = authenticatedProcedure
  .meta(useEnvelopeMeta)
  .input(ZUseEnvelopeRequestSchema)
  .output(ZUseEnvelopeResponseSchema)
  .mutation(async ({ input, ctx }) => {
    const { user, teamId } = ctx;

    const { payload, files = [] } = input;

    const {
      envelopeId,
      externalId,
      recipients = [],
      distributeDocument,
      includeContents,
      customDocumentData = [],
      folderId,
      prefillFields,
      override,
      attachments,
      formValues,
    } = payload;

    ctx.logger.info({
      input: {
        envelopeId,
        folderId,
      },
    });

    const limits = await getServerLimits({ userId: user.id, teamId });

    if (limits.remaining.documents === 0) {
      throw new AppError(AppErrorCode.LIMIT_EXCEEDED, {
        message: 'You have reached your document limit.',
      });
    }

    // Verify the template exists and get envelope items
    const envelope = await getEnvelopeById({
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      type: EnvelopeType.TEMPLATE,
      userId: user.id,
      teamId,
    });

    if (files.length > envelope.envelopeItems.length) {
      throw new AppError(AppErrorCode.INVALID_BODY, {
        message: `You cannot upload more than ${envelope.envelopeItems.length} envelope items per envelope`,
      });
    }

    const filesToUpload = files
      .map((file, index) => ({ file, index }))
      .filter(({ file, index }) =>
        customDocumentData.some((mapping) => mapping.identifier === file.name || mapping.identifier === index),
      );

    // Process uploaded files and create document data for them
    const uploadedFiles = await Promise.all(
      filesToUpload.map(async ({ file, index }) => {
        // We disable flattening here since `createDocumentFromTemplate` will handle it.
        const { documentData } = await putNormalizedPdfFileServerSide(file, {
          flattenForm: false,
        });

        return {
          index,
          name: file.name,
          documentDataId: documentData.id,
        };
      }),
    );

    // Map custom document data using identifiers
    const customDocumentDataMapped = customDocumentData.map((mapping) => {
      const uploadedFile =
        mapping.identifier === undefined
          ? undefined
          : match(mapping.identifier)
              .with(P.string, (name) => uploadedFiles.find((file) => file.name === name))
              .with(P.number, (index) => uploadedFiles.find((file) => file.index === index))
              .exhaustive();

      if (mapping.identifier !== undefined && !uploadedFile) {
        throw new AppError(AppErrorCode.NOT_FOUND, {
          message: `File with identifier "${mapping.identifier}" not found in uploaded files`,
        });
      }

      // Verify that the envelopeItemId exists in the template
      const envelopeItem = envelope.envelopeItems.find((item) => item.id === mapping.envelopeItemId);

      if (!envelopeItem) {
        throw new AppError(AppErrorCode.NOT_FOUND, {
          message: `Envelope item with ID "${mapping.envelopeItemId}" not found in template`,
        });
      }

      return {
        documentDataId: uploadedFile?.documentDataId,
        envelopeItemId: mapping.envelopeItemId,
        title: mapping.title ?? (uploadedFile ? getUploadedFileTitle(uploadedFile.name) : undefined),
      };
    });

    // Create document from template
    const createdEnvelope = await createDocumentFromTemplate({
      id: {
        type: 'envelopeId',
        id: envelopeId,
      },
      externalId,
      teamId,
      userId: user.id,
      recipients,
      customDocumentData: customDocumentDataMapped,
      requestMetadata: ctx.metadata,
      folderId,
      prefillFields,
      override,
      attachments,
      includeContents,
      formValues,
    });

    // Distribute document if requested
    if (distributeDocument) {
      await sendDocument({
        id: {
          type: 'envelopeId',
          id: createdEnvelope.id,
        },
        userId: user.id,
        teamId,
        requestMetadata: ctx.metadata,
      }).catch((err) => {
        console.error(err);

        // Keep specific errors (e.g. a missing signature field) so callers
        // can act on them, only generic failures become a send failure.
        if (err instanceof AppError) {
          throw err;
        }

        throw new AppError('DOCUMENT_SEND_FAILED');
      });
    }

    return {
      id: createdEnvelope.id,
      recipients: createdEnvelope.recipients.map((recipient) => ({
        id: recipient.id,
        name: recipient.name,
        email: recipient.email,
        token: recipient.token,
        role: recipient.role,
        signingOrder: recipient.signingOrder,
        signingUrl: formatSigningLink(recipient.token),
      })),
    };
  });

/**
 * Only `.pdf` file names are used, since nameless uploads are given the name `blob`.
 *
 * Returns undefined to keep the template envelope item title.
 */
const getUploadedFileTitle = (fileName: string) => {
  const title = removePdfExtension(fileName);

  if (title === fileName) {
    return undefined;
  }

  const parsedTitle = ZDocumentTitleSchema.safeParse(title);

  return parsedTitle.success ? parsedTitle.data : undefined;
};
