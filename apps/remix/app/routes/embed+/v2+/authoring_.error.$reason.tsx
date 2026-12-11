import { EmbedAuthoringError } from '~/components/embed/authoring/embed-authoring-error';

import type { Route } from './+types/authoring_.error.$reason';

export default function EmbedAuthoringV2ErrorPage({ params }: Route.ComponentProps) {
  return <EmbedAuthoringError reason={params.reason} />;
}
