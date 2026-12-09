import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import { Button } from '@documenso/ui/primitives/button';
import { Label } from '@documenso/ui/primitives/label';
import { Popover, PopoverContent, PopoverTrigger } from '@documenso/ui/primitives/popover';
import { Separator } from '@documenso/ui/primitives/separator';
import { Switch } from '@documenso/ui/primitives/switch';
import { Trans, useLingui } from '@lingui/react/macro';
import { SlidersHorizontalIcon } from 'lucide-react';

import { EnvelopePdfViewerZoomControls } from '~/components/general/pdf-viewer/pdf-viewer-toolbar';

export const EnvelopeEditorViewOptions = ({ allowContents }: { allowContents: boolean }) => {
  const { t } = useLingui();
  const { viewerControls } = useCurrentEnvelopeRender();
  const { fieldsVisibility, setFieldsVisibility, contentsVisibility, setContentsVisibility } = viewerControls;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" className="ml-auto gap-2 px-3 text-muted-foreground">
          <SlidersHorizontalIcon className="h-4 w-4" />
          <Trans>View options</Trans>
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" collisionPadding={8} aria-label={t`View options`} className="w-64 p-2 md:hidden">
        <div className="flex items-center gap-0.5 pl-2 [&_button]:p-3">
          <span className="mr-auto text-sm">
            <Trans>Zoom</Trans>
          </span>
          <EnvelopePdfViewerZoomControls />
        </div>

        <Separator className="my-1" />

        <Label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-2">
          <Trans>Show fields</Trans>
          <Switch
            checked={fieldsVisibility !== 'hidden'}
            onCheckedChange={(checked) => setFieldsVisibility(checked ? 'visible' : 'hidden')}
          />
        </Label>

        {allowContents && (
          <Label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-2">
            <Trans>Show contents</Trans>
            <Switch
              checked={contentsVisibility !== 'hidden'}
              onCheckedChange={(checked) => setContentsVisibility(checked ? 'visible' : 'hidden')}
            />
          </Label>
        )}
      </PopoverContent>
    </Popover>
  );
};
