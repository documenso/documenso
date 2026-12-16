import { EnvelopeEditorProvider } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import type { SupportedLanguageCodes } from '@documenso/lib/constants/i18n';
import { captureServerEvent } from '@documenso/lib/server-only/analytics/capture-server-event';
import { verifyEmbeddingPresignToken } from '@documenso/lib/server-only/embedding-presign/verify-embedding-presign-token';
import { getTeamSettings } from '@documenso/lib/server-only/team/get-team-settings';
import { ZDefaultRecipientsSchema } from '@documenso/lib/types/default-recipients';
import type { TDocumentMetaDateFormat } from '@documenso/lib/types/document-meta';
import type { TEditorEnvelope } from '@documenso/lib/types/envelope-editor';
import {
  type TEmbedCreateEnvelopeAuthoring,
  ZEmbedCreateEnvelopeAuthoringSchema,
} from '@documenso/lib/types/envelope-editor';
import type { TEnvelopeFieldAndMeta } from '@documenso/lib/types/field-meta';
import { fireAndForget } from '@documenso/lib/universal/fire-and-forget';
import { extractDerivedDocumentMeta } from '@documenso/lib/utils/document';
import {
  buildEmbeddedEditorOptions,
  buildEmbeddedFeatures,
  getPendingEmbedImagesToUpload,
} from '@documenso/lib/utils/embed-config';
import { prisma } from '@documenso/prisma';
import { trpc } from '@documenso/trpc/react';
import type { TCreateEmbeddingEnvelopePayload } from '@documenso/trpc/server/embedding-router/create-embedding-envelope.types';
import { Spinner } from '@documenso/ui/primitives/spinner';
import { useToast } from '@documenso/ui/primitives/use-toast';
import { Trans, useLingui } from '@lingui/react/macro';
import {
  DocumentSigningOrder,
  DocumentStatus,
  EnvelopeType,
  ReadStatus,
  RecipientRole,
  SendStatus,
  SigningStatus,
} from '@prisma/client';
import { CheckCircle2Icon } from 'lucide-react';
import { useLayoutEffect, useMemo, useState } from 'react';
import { redirect } from 'react-router';

import { EnvelopeEditor } from '~/components/general/envelope-editor/envelope-editor';
import { EnvelopeEditorRenderProviderWrapper } from '~/components/general/envelope-editor/envelope-editor-renderer-provider-wrapper';
import { getEmbedAuthoringErrorPath } from '~/utils/embed-authoring-error';
import { superLoaderJson, useSuperLoaderData } from '~/utils/super-json-loader';

import type { Route } from './+types/envelope.create._index';

export const shouldRevalidate = () => false;

export const loader = async ({ request }: Route.LoaderArgs) => {
  const url = new URL(request.url);

  // We know that the token is present because we're checking it in the parent _layout route
  const token = url.searchParams.get('token') || '';

  if (!token) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'invalid-token'));
  }

  // We also know that the token is valid, but we need the userId + teamId
  const result = await verifyEmbeddingPresignToken({ token }).catch(() => null);

  if (!result) {
    throw redirect(getEmbedAuthoringErrorPath('v2', 'invalid-token'));
  }

  const teamSettings = await getTeamSettings({
    userId: result.userId,
    teamId: result.teamId,
  });

  const organisationEmails = await prisma.organisationEmail.findMany({
    where: {
      organisation: {
        members: {
          some: {
            userId: result.userId,
          },
        },
        teams: {
          some: {
            id: result.teamId,
          },
        },
      },
    },
    orderBy: {
      createdAt: 'desc',
    },
    select: {
      id: true,
      email: true,
    },
  });

  fireAndForget(async () => {
    const team = result.teamId
      ? await prisma.team.findFirst({
          where: {
            id: result.teamId,
          },
          select: {
            organisationId: true,
          },
        })
      : null;

    captureServerEvent({
      event: 'App: Embed Session Started',
      userId: result.userId,
      organisationId: team?.organisationId,
      teamId: result.teamId ?? undefined,
      properties: {
        type: 'authoring',
        version: 'v2',
      },
    });
  });

  return superLoaderJson({
    token,
    tokenUserId: result.userId,
    tokenTeamId: result.teamId,
    teamSettings,
    organisationEmails,
  });
};

export default function EmbeddingAuthoringEnvelopeCreatePage() {
  const [hasInitialized, setHasInitialized] = useState(false);
  const [embedAuthoringOptions, setEmbedAuthoringOptions] = useState<TEmbedCreateEnvelopeAuthoring | null>(null);

  useLayoutEffect(() => {
    try {
      const hash = window.location.hash.slice(1);

      if (hash) {
        const result = ZEmbedCreateEnvelopeAuthoringSchema.safeParse(JSON.parse(decodeURIComponent(atob(hash))));

        if (result.success) {
          setEmbedAuthoringOptions({
            ...result.data,
            features: buildEmbeddedFeatures(result.data.features),
          });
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

  return <EnvelopeCreatePage embedAuthoringOptions={embedAuthoringOptions} />;
}

type EnvelopeCreatePageProps = {
  embedAuthoringOptions: TEmbedCreateEnvelopeAuthoring;
};

const EnvelopeCreatePage = ({ embedAuthoringOptions }: EnvelopeCreatePageProps) => {
  const { token, tokenUserId, tokenTeamId, teamSettings, organisationEmails } = useSuperLoaderData<typeof loader>();

  const { t } = useLingui();
  const { toast } = useToast();

  const [isCreatingEnvelope, setIsCreatingEnvelope] = useState(false);
  const [createdEnvelope, setCreatedEnvelope] = useState<{ id: string } | null>(null);

  const { mutateAsync: createEmbeddingEnvelope } = trpc.embeddingPresign.createEmbeddingEnvelope.useMutation();

  const buildCreateEnvelopeRequest = (
    envelope: Omit<TEditorEnvelope, 'id'>,
  ): { payload: TCreateEmbeddingEnvelopePayload; files: File[]; contentImages: File[] } => {
    const sortedItems = [...envelope.envelopeItems].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    const itemIdToIndex = new Map<string, number>();

    sortedItems.forEach((item, index) => {
      itemIdToIndex.set(String(item.id), index);
    });

    const files: File[] = [];

    for (const item of sortedItems) {
      if (!item.data) {
        throw new Error(`Envelope item "${item.title ?? item.id}" has no PDF data`);
      }

      files.push(
        new File([item.data], item.title, {
          type: 'application/pdf',
        }),
      );
    }

    const recipients = envelope.recipients.map((recipient) => {
      const recipientFields = envelope.fields.filter((f) => f.recipientId === recipient.id);

      const fields = recipientFields.map((field) => {
        return {
          identifier: itemIdToIndex.get(String(field.envelopeItemId)),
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
        };
      });

      return {
        email: recipient.email,
        name: recipient.name,
        role: recipient.role,
        signingOrder: recipient.signingOrder ?? undefined,
        accessAuth: recipient.authOptions?.accessAuth ?? [],
        actionAuth: recipient.authOptions?.actionAuth ?? [],
        fields,
      };
    });

    const imagesToUpload = getPendingEmbedImagesToUpload(envelope.contents);

    const contents = envelope.contents.map((content) => {
      const image = imagesToUpload.find((imageToUpload) => imageToUpload.id === content.dataContentId);

      // Nothing is uploaded before the envelope exists, so every image must
      // go along with the request.
      if (content.dataContentId && !image) {
        throw new Error(`Content "${content.id}" has no image data`);
      }

      return {
        identifier: itemIdToIndex.get(content.envelopeItemId),
        contentMeta: content.contentMeta,
        imageIndex: image?.index,
      };
    });

    const contentImages = imagesToUpload.map((image) => image.file);

    const payload: TCreateEmbeddingEnvelopePayload = {
      title: envelope.title,
      type: envelope.type,
      externalId: envelope.externalId ?? undefined,
      visibility: envelope.visibility,
      globalAccessAuth: envelope.authOptions?.globalAccessAuth?.length
        ? envelope.authOptions?.globalAccessAuth
        : undefined,
      globalActionAuth: envelope.authOptions?.globalActionAuth?.length
        ? envelope.authOptions?.globalActionAuth
        : undefined,
      folderId: envelope.folderId ?? undefined,
      recipients,
      contents,
      attachments: envelope.attachments,
      meta: {
        ...envelope.documentMeta,
        subject: envelope.documentMeta.subject ?? undefined,
        message: envelope.documentMeta.message ?? undefined,
        timezone: envelope.documentMeta.timezone ?? undefined,
        distributionMethod: envelope.documentMeta.distributionMethod ?? undefined,
        signingOrder: envelope.documentMeta.signingOrder ?? undefined,
        allowDictateNextSigner: envelope.documentMeta.allowDictateNextSigner ?? undefined,
        redirectUrl: envelope.documentMeta.redirectUrl ?? undefined,
        typedSignatureEnabled: envelope.documentMeta.typedSignatureEnabled ?? undefined,
        uploadSignatureEnabled: envelope.documentMeta.uploadSignatureEnabled ?? undefined,
        drawSignatureEnabled: envelope.documentMeta.drawSignatureEnabled ?? undefined,
        dateFormat: (envelope.documentMeta.dateFormat as TDocumentMetaDateFormat) ?? undefined,
        language: envelope.documentMeta.language as SupportedLanguageCodes,
      },
    };

    return { payload, files, contentImages };
  };

  const createEmbeddedEnvelope = async (envelopeWithoutId: Omit<TEditorEnvelope, 'id'>) => {
    if (isCreatingEnvelope) {
      return;
    }

    setIsCreatingEnvelope(true);

    try {
      const { payload, files, contentImages } = buildCreateEnvelopeRequest(envelopeWithoutId);

      const formData = new FormData();
      formData.append('payload', JSON.stringify(payload));

      for (const file of files) {
        formData.append('files', file);
      }

      for (const contentImage of contentImages) {
        formData.append('contentImages', contentImage);
      }

      const { id } = await createEmbeddingEnvelope(formData);

      // Send a message to the parent window with the document details
      if (window.parent !== window) {
        window.parent.postMessage(
          {
            type: 'envelope-created',
            envelopeId: id,
            externalId: envelopeWithoutId.externalId,
          },
          '*',
        );
      }

      setCreatedEnvelope({ id });
    } catch (err) {
      console.error('Failed to create envelope:', err);

      toast({
        variant: 'destructive',
        title: t`Error`,
        description: t`Failed to create document. Please try again.`,
      });
    }

    setIsCreatingEnvelope(false);
  };

  const embedded = useMemo(
    () => ({
      presignToken: token,
      mode: 'create' as const,
      onCreate: async (envelope: Omit<TEditorEnvelope, 'id'>) => createEmbeddedEnvelope(envelope),
      customBrandingLogo: Boolean(teamSettings.brandingEnabled && teamSettings.brandingLogo),
      user: embedAuthoringOptions.user,
    }),
    [token],
  );

  const editorConfig = useMemo(() => {
    return buildEmbeddedEditorOptions(embedAuthoringOptions.features, embedded);
  }, [embedAuthoringOptions.features, embedded]);

  const initialEnvelope = useMemo((): TEditorEnvelope => {
    const defaultDocumentMeta = extractDerivedDocumentMeta(teamSettings, undefined);

    const defaultRecipients = teamSettings.defaultRecipients
      ? ZDefaultRecipientsSchema.parse(teamSettings.defaultRecipients)
      : [];

    const recipients: TEditorEnvelope['recipients'] = defaultRecipients.map((recipient, index) => ({
      id: -(index + 1),
      envelopeId: '',
      email: recipient.email,
      name: recipient.name,
      role: recipient.role,
      token: '',
      readStatus: ReadStatus.NOT_OPENED,
      signingStatus: SigningStatus.NOT_SIGNED,
      sendStatus: SendStatus.NOT_SENT,
      documentDeletedAt: null,
      expired: null,
      signedAt: null,
      authOptions: {
        accessAuth: [],
        actionAuth: [],
      },
      signingOrder: index + 1,
      rejectionReason: null,
      expiresAt: null,
      expirationNotifiedAt: null,
    }));

    const type = embedAuthoringOptions.type;

    return {
      id: '',
      secondaryId: '',
      internalVersion: 2,
      type,
      status: DocumentStatus.DRAFT,
      source: 'DOCUMENT',
      visibility: teamSettings.documentVisibility,
      templateType: 'PRIVATE',
      completedAt: null,
      deletedAt: null,
      title: type === EnvelopeType.DOCUMENT ? 'Document Title' : 'Template Title',
      authOptions: {
        globalAccessAuth: [],
        globalActionAuth: [],
      },
      publicTitle: '',
      publicDescription: '',
      userId: tokenUserId,
      teamId: tokenTeamId,
      folderId: embedAuthoringOptions?.folderId ?? null,
      documentMeta: {
        id: '',
        ...defaultDocumentMeta,
        // A default recipient saved as an assistant needs sequential signing,
        // otherwise the server refuses to create the envelope.
        signingOrder: recipients.some((recipient) => recipient.role === RecipientRole.ASSISTANT)
          ? DocumentSigningOrder.SEQUENTIAL
          : defaultDocumentMeta.signingOrder,
      },
      recipients,
      fields: [],
      contents: [],
      envelopeItems: [],
      directLink: null,
      team: {
        id: tokenTeamId,
        url: '',
        organisationId: '',
      },
      user: {
        id: tokenUserId,
        name: '',
        email: '',
      },
      externalId: embedAuthoringOptions?.externalId ?? null,
      attachments: [],
    };
  }, []);

  return (
    <div className="relative min-h-screen min-w-screen">
      {isCreatingEnvelope && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background">
          <Spinner />

          <p className="mt-2 text-muted-foreground text-sm">
            {initialEnvelope.type === EnvelopeType.DOCUMENT ? (
              <Trans>Creating Document</Trans>
            ) : (
              <Trans>Creating Template</Trans>
            )}
          </p>
        </div>
      )}

      {createdEnvelope && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-background">
          <div className="mx-auto w-full max-w-md text-center">
            <CheckCircle2Icon className="mx-auto h-16 w-16 text-primary" />

            <h1 className="mt-6 font-bold text-2xl">
              {initialEnvelope.type === EnvelopeType.TEMPLATE ? (
                <Trans>Template Created</Trans>
              ) : (
                <Trans>Document Created</Trans>
              )}
            </h1>

            <p className="mt-2 text-muted-foreground">
              {initialEnvelope.type === EnvelopeType.TEMPLATE ? (
                <Trans>Your template has been created successfully</Trans>
              ) : (
                <Trans>Your document has been created successfully</Trans>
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
