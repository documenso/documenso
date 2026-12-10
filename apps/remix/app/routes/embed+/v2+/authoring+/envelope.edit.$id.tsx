import { EnvelopeEditorProvider } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import type { SupportedLanguageCodes } from '@documenso/lib/constants/i18n';
import { captureServerEvent } from '@documenso/lib/server-only/analytics/capture-server-event';
import { verifyEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/verify-embedding-presign-token';
import { getEditorEnvelopeById } from '@documenso/lib/server-only/envelope/get-editor-envelope-by-id';
import { getTeamSettings } from '@documenso/lib/server-only/team/get-team-settings';
import type { TDocumentMetaDateFormat } from '@documenso/lib/types/document-meta';
import type { TEditorEnvelope } from '@documenso/lib/types/envelope-editor';
import {
  type TEmbedEditEnvelopeAuthoring,
  ZEmbedEditEnvelopeAuthoringSchema,
} from '@documenso/lib/types/envelope-editor';
import type { TEnvelopeFieldAndMeta } from '@documenso/lib/types/field-meta';
import {
  buildEmbeddedEditorOptions,
  getPendingEmbedImagesToUpload,
  PRESIGNED_ENVELOPE_ITEM_ID_PREFIX,
} from '@documenso/lib/utils/embed-config';
import { prisma } from '@documenso/prisma';
import { trpc } from '@documenso/trpc/react';
import type { TUpdateEmbeddingEnvelopePayload } from '@documenso/trpc/server/embedding-router/update-embedding-envelope.types';
import { Spinner } from '@documenso/ui/primitives/spinner';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import { EnvelopeType } from '@prisma/client';
import { CheckCircle2Icon } from 'lucide-react';
import { useLayoutEffect, useMemo, useState } from 'react';
import { redirect, type ShouldRevalidateFunctionArgs } from 'react-router';

import { EnvelopeEditor } from '~/components/general/envelope-editor/envelope-editor';
import { EnvelopeEditorRenderProviderWrapper } from '~/components/general/envelope-editor/envelope-editor-renderer-provider-wrapper';
import { getEmbedAuthoringErrorPath } from '~/utils/embed-authoring-error';
import { superLoaderJson, useSuperLoaderData } from '~/utils/super-json-loader';

import type { Route } from './+types/envelope.edit.$id';

export const shouldRevalidate = ({ currentParams, nextParams }: ShouldRevalidateFunctionArgs) => {
  return currentParams.id !== nextParams.id;
};

export const loader = async ({ request, params }: Route.LoaderArgs) => {
  const url = new URL(request.url);

  const { id } = params;

  if (!id || !id.startsWith('envelope_')) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'invalid-id'));
  }

  // We know that the token is present because we're checking it in the parent _layout route
  const token = url.searchParams.get('token') || '';

  if (!token) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'invalid-token'));
  }

  // We also know that the token is valid, but we need the userId + teamId
  const result = await verifyEmbeddingPresignToken({ token, scope: `envelopeId:${id}` }).catch(() => null);

  if (!result) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'invalid-token'));
  }

  const [settings, envelope] = await Promise.all([
    getTeamSettings({
      userId: result.userId,
      teamId: result.teamId,
    }),
    getEditorEnvelopeById({
      id: {
        type: 'envelopeId',
        id,
      },
      type: null,
      userId: result.userId,
      teamId: result.teamId,
    }).catch(() => null),
  ]);

  if (!envelope) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'not-found'));
  }

  // V1 envelopes belong to the V1 embed editor. The V2 editor offers settings, such as field
  // groups, which the server rejects for V1 envelopes, so saving could never succeed.
  if (envelope.internalVersion !== 2) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'version-mismatch'));
  }

  const organisationEmails = await prisma.organisationEmail.findMany({
    where: {
      organisationId: envelope.team.organisationId,
    },
    orderBy: {
      createdAt: 'desc',
    },
    select: {
      id: true,
      email: true,
    },
  });

  let brandingLogo: string | undefined;

  if (settings.brandingEnabled && settings.brandingLogo) {
    brandingLogo = settings.brandingLogo;
  }

  captureServerEvent({
    event: 'App: Embed Session Started',
    userId: result.userId,
    organisationId: envelope.team.organisationId,
    teamId: result.teamId ?? undefined,
    properties: {
      type: 'authoring',
      version: 'v2',
      envelopeId: envelope.id,
    },
  });

  return superLoaderJson({
    token,
    envelope,
    organisationEmails,
    brandingLogo,
  });
};

export default function EmbeddingAuthoringEnvelopeEditPage() {
  const [hasInitialized, setHasInitialized] = useState(false);
  const [embedAuthoringOptions, setEmbedAuthoringOptions] = useState<TEmbedEditEnvelopeAuthoring | null>(null);

  useLayoutEffect(() => {
    try {
      const hash = window.location.hash.slice(1);

      if (hash) {
        const result = ZEmbedEditEnvelopeAuthoringSchema.safeParse(JSON.parse(decodeURIComponent(atob(hash))));

        if (result.success) {
          setEmbedAuthoringOptions(result.data);
        }
      }
    } catch (err) {
      console.error('Error parsing embedding params:', err);
    }

    setHasInitialized(true);
  }, []);

  if (!hasInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner />
      </div>
    );
  }

  if (!embedAuthoringOptions) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Trans>Invalid Embedding Parameters</Trans>
      </div>
    );
  }

  return <EnvelopeEditPage embedAuthoringOptions={embedAuthoringOptions} />;
}

type EnvelopeEditPageProps = {
  embedAuthoringOptions: TEmbedEditEnvelopeAuthoring;
};

const EnvelopeEditPage = ({ embedAuthoringOptions }: EnvelopeEditPageProps) => {
  const { envelope, token, brandingLogo, organisationEmails } = useSuperLoaderData<typeof loader>();

  const { t } = useLingui();
  const { toast } = useToast();

  const [isUpdatingEnvelope, setIsUpdatingEnvelope] = useState(false);
  const [updatedEnvelope, setUpdatedEnvelope] = useState<{ id: string } | null>(null);

  const { mutateAsync: updateEmbeddingEnvelope } = trpc.embeddingPresign.updateEmbeddingEnvelope.useMutation();

  const buildUpdateEnvelopeRequest = (
    envelope: TEditorEnvelope,
  ): { payload: TUpdateEmbeddingEnvelopePayload; files: File[]; contentImages: File[] } => {
    const files: File[] = [];

    const envelopeItems = envelope.envelopeItems.map((item) => {
      const isNewItem = item.id.startsWith(PRESIGNED_ENVELOPE_ITEM_ID_PREFIX);

      // Attach any new or replacement envelope item files to the request.
      if (item.data) {
        files.push(
          new File([item.data], item.title?.endsWith('.pdf') ? item.title : `${item.title ?? 'document'}.pdf`, {
            type: 'application/pdf',
          }),
        );
      }

      return {
        id: item.id,
        title: item.title,
        order: item.order,
        // For new items, use `index` to reference the file.
        index: isNewItem && item.data ? files.length - 1 : undefined,
        // For existing items being replaced, use `replaceFileIndex`.
        replaceFileIndex: !isNewItem && item.data ? files.length - 1 : undefined,
      };
    });

    const recipients = envelope.recipients.map((recipient) => {
      const recipientFields = envelope.fields.filter((f) => f.recipientId === recipient.id);

      const fields = recipientFields.map((field) => ({
        id: field.id,
        envelopeItemId: field.envelopeItemId,
        page: field.page,
        positionX: Number(field.positionX),
        positionY: Number(field.positionY),
        width: Number(field.width),
        height: Number(field.height),
        groupId: field.groupId,
        externalId: field.externalId,
        ...({
          type: field.type,
          fieldMeta: field.fieldMeta ?? undefined,
        } as TEnvelopeFieldAndMeta),
      }));

      return {
        // Unsaved recipients have negative placeholder ids. Without the id of a saved one, the
        // server deletes and recreates it, which wipes a signature already made.
        id: recipient.id > 0 ? recipient.id : undefined,
        identifierType: recipient.identifierType,
        identifierValue: recipient.identifierValue,
        name: recipient.name,
        role: recipient.role,
        signingOrder: recipient.signingOrder ?? undefined,
        accessAuth: recipient.authOptions?.accessAuth ?? [],
        actionAuth: recipient.authOptions?.actionAuth ?? [],
        fields,
      };
    });

    // Removes duplicate content images, and gets the files to upload.
    const imagesToUpload = getPendingEmbedImagesToUpload(envelope.contents);

    const contentImages = imagesToUpload.map((image) => image.file);

    const contents = envelope.contents.map((content) => {
      const image = imagesToUpload.find((imageToUpload) => imageToUpload.id === content.dataContentId);

      // A new image is referenced by its index, an uploaded one by its ID.
      return {
        id: content.id,
        envelopeItemId: content.envelopeItemId,
        contentMeta: content.contentMeta,
        dataContentId: image ? null : content.dataContentId,
        imageIndex: image?.index,
      };
    });

    const payload: TUpdateEmbeddingEnvelopePayload = {
      envelopeId: envelope.id,
      data: {
        title: envelope.title,
        externalId: envelope.externalId,
        visibility: envelope.visibility,
        globalAccessAuth: envelope.authOptions?.globalAccessAuth,
        globalActionAuth: envelope.authOptions?.globalActionAuth,
        folderId: envelope.folderId,
        recipients,
        envelopeItems,
        attachments: envelope.attachments,
        contents,
      },
      meta: {
        ...envelope.documentMeta,
        subject: envelope.documentMeta.subject ?? undefined,
        message: envelope.documentMeta.message ?? undefined,
        timezone: envelope.documentMeta.timezone ?? undefined,
        distributionMethod: envelope.documentMeta.distributionMethod ?? undefined,
        signingOrder: envelope.documentMeta.signingOrder ?? undefined,
        allowDictateNextSigner: envelope.documentMeta.allowDictateNextSigner ?? undefined,
        redirectUrl: envelope.documentMeta.redirectUrl ?? undefined,
        typedSignatureEnabled: envelope.documentMeta.typedSignatureEnabled, //
        uploadSignatureEnabled: envelope.documentMeta.uploadSignatureEnabled, //
        drawSignatureEnabled: envelope.documentMeta.drawSignatureEnabled, //
        dateFormat: (envelope.documentMeta.dateFormat as TDocumentMetaDateFormat) ?? undefined,
        language: envelope.documentMeta.language as SupportedLanguageCodes,
      },
    };

    return { payload, files, contentImages };
  };

  const updateEmbeddedEnvelope = async (envelope: TEditorEnvelope) => {
    if (isUpdatingEnvelope) {
      return;
    }

    setIsUpdatingEnvelope(true);

    try {
      const { payload, files, contentImages } = buildUpdateEnvelopeRequest(envelope);

      const formData = new FormData();
      formData.append('payload', JSON.stringify(payload));

      for (const file of files) {
        formData.append('files', file);
      }

      for (const contentImage of contentImages) {
        formData.append('contentImages', contentImage);
      }

      await updateEmbeddingEnvelope(formData);

      // Send a message to the parent window with the document details
      if (window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'envelope-updated',
            envelopeId: envelope.id,
            externalId: envelope.externalId || null,
          },
          '*',
        );
      }

      // Navigate to the completion page.
      setUpdatedEnvelope({ id: envelope.id });
    } catch (err) {
      console.error('Failed to update envelope:', err);

      toast({
        variant: 'destructive',
        title: t`Error`,
        description: t`Failed to update envelope. Please try again.`,
      });
    }

    setIsUpdatingEnvelope(false);
  };

  const embedded = useMemo(
    () => ({
      presignToken: token,
      mode: 'edit' as const,
      onUpdate: async (envelope: TEditorEnvelope) => updateEmbeddedEnvelope(envelope),
      customBrandingLogo: Boolean(brandingLogo),
      user: embedAuthoringOptions.user,
    }),
    [token, brandingLogo, embedAuthoringOptions.user],
  );

  const editorConfig = useMemo(() => {
    return buildEmbeddedEditorOptions(embedAuthoringOptions.features, embedded);
  }, [embedAuthoringOptions.features, embedded]);

  const initialEnvelope = useMemo(
    () => ({
      ...envelope,
      externalId: embedAuthoringOptions?.externalId || envelope.externalId || null,
    }),
    [envelope, embedAuthoringOptions?.externalId],
  );

  return (
    <div className="relative min-h-screen min-w-screen">
      {isUpdatingEnvelope && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background">
          <Spinner />

          <p className="mt-2 text-muted-foreground text-sm">
            {envelope.type === EnvelopeType.DOCUMENT ? (
              <Trans>Updating Document</Trans>
            ) : (
              <Trans>Updating Template</Trans>
            )}
          </p>
        </div>
      )}

      {updatedEnvelope && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background">
          <div className="mx-auto w-full max-w-md text-center">
            <CheckCircle2Icon className="mx-auto h-16 w-16 text-primary" />

            <h1 className="mt-6 font-bold text-2xl">
              {envelope.type === EnvelopeType.TEMPLATE ? (
                <Trans>Template Updated</Trans>
              ) : (
                <Trans>Document Updated</Trans>
              )}
            </h1>

            <p className="mt-2 text-muted-foreground">
              {envelope.type === EnvelopeType.TEMPLATE ? (
                <Trans>Your template has been updated successfully</Trans>
              ) : (
                <Trans>Your document has been updated successfully</Trans>
              )}
            </p>
          </div>
        </div>
      )}

      <EnvelopeEditorProvider
        initialEnvelope={initialEnvelope}
        editorConfig={editorConfig}
        organisationEmails={organisationEmails}
      >
        <EnvelopeEditorRenderProviderWrapper presignedToken={token}>
          <EnvelopeEditor />
        </EnvelopeEditorRenderProviderWrapper>
      </EnvelopeEditorProvider>
    </div>
  );
};
