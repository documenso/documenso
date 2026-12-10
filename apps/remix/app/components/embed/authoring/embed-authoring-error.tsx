import { Trans } from '@lingui/react/macro';
import { match } from 'ts-pattern';

import { ZEmbedAuthoringErrorReasonSchema } from '~/utils/embed-authoring-error';

const EMBEDDING_EDITOR_DOCS_URL = 'https://docs.documenso.com/docs/developers/embedding/editor';

export type EmbedAuthoringErrorProps = {
  reason: string | undefined;
};

export const EmbedAuthoringError = ({ reason }: EmbedAuthoringErrorProps) => {
  const parsedReason = ZEmbedAuthoringErrorReasonSchema.safeParse(reason);

  const { heading, description, checks } = match(parsedReason.success ? parsedReason.data : null)
    .with('invalid-token', () => ({
      heading: <Trans>Invalid presign token</Trans>,
      description: (
        <Trans>The token is missing, has expired, or is scoped to a different document, template or envelope.</Trans>
      ),
      checks: [
        <Trans key="presign">Pass a presign token, not an API token.</Trans>,
        <Trans key="expired">Create a new token if this one has expired. They last 1 hour by default.</Trans>,
        <Trans key="scope">If the token has a scope, it must match the ID you are editing.</Trans>,
        <Trans key="staging">
          On staging, set the <Highlight>host</Highlight> prop to https://stg-app.documenso.com.
        </Trans>,
      ],
    }))
    .with('not-found', () => ({
      heading: <Trans>Not found</Trans>,
      description: <Trans>We couldn't find what you are trying to edit.</Trans>,
      checks: [
        <Trans key="id">Check that the ID is correct and has not been deleted.</Trans>,
        <Trans key="team">Create the presign token with an API token from the team that owns it.</Trans>,
      ],
    }))
    .with('invalid-id', () => ({
      heading: <Trans>Invalid ID</Trans>,
      description: <Trans>This ID cannot be opened in this editor.</Trans>,
      checks: [
        <Trans key="envelope">
          <Highlight>EmbedUpdateEnvelope</Highlight> takes an envelope ID, such as envelope_abc123.
        </Trans>,
        <Trans key="legacy">
          <Highlight>EmbedUpdateDocumentV1</Highlight> and <Highlight>EmbedUpdateTemplateV1</Highlight> take a numeric
          ID.
        </Trans>,
      ],
    }))
    .with('version-mismatch', () => ({
      heading: <Trans>Editor version mismatch</Trans>,
      description: <Trans>This was created with a different version of the editor.</Trans>,
      checks: [
        <Trans key="v1">
          Documents and templates from the V1 editor open in <Highlight>EmbedUpdateDocumentV1</Highlight> or{' '}
          <Highlight>EmbedUpdateTemplateV1</Highlight>.
        </Trans>,
        <Trans key="v2">
          Envelopes from the V2 editor open in <Highlight>EmbedUpdateEnvelope</Highlight>.
        </Trans>,
      ],
    }))
    .with(null, () => ({
      heading: <Trans>Something went wrong</Trans>,
      description: <Trans>The editor could not be opened.</Trans>,
      checks: [],
    }))
    .exhaustive();

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-background p-6">
      <div className="w-full max-w-lg">
        <p className="font-medium text-muted-foreground text-sm">
          <Trans>Embedded editor</Trans>
        </p>

        <h1 className="mt-2 font-semibold text-2xl text-foreground tracking-tight">{heading}</h1>

        <p className="mt-2 text-muted-foreground text-sm leading-relaxed">{description}</p>

        {checks.length > 0 && (
          <div className="mt-6 border-t pt-6">
            <p className="font-medium text-foreground text-sm">
              <Trans>Things to check</Trans>
            </p>

            <ol className="mt-3 space-y-2">
              {checks.map((check, index) => (
                <li key={check.key} className="flex gap-3 text-muted-foreground text-sm leading-relaxed">
                  <span className="w-4 shrink-0 text-right text-muted-foreground/70 tabular-nums">{index + 1}.</span>
                  <span>{check}</span>
                </li>
              ))}
            </ol>
          </div>
        )}

        <a
          href={EMBEDDING_EDITOR_DOCS_URL}
          target="_blank"
          rel="noreferrer"
          className="mt-6 inline-block font-medium text-foreground text-sm underline underline-offset-4 hover:text-muted-foreground"
        >
          <Trans>Embedding docs</Trans>
        </a>
      </div>
    </div>
  );
};

const Highlight = ({ children }: { children?: React.ReactNode }) => (
  <span className="font-medium text-foreground">{children}</span>
);
