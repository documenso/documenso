import { useCurrentEnvelopeEditor } from '@documenso/lib/client-only/providers/envelope-editor-provider';
import { useCurrentEnvelopeRender } from '@documenso/lib/client-only/providers/envelope-render-provider';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { Plural, Trans, useLingui } from '@lingui/react/macro';
import { ChevronDownIcon, PencilIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { EnvelopeItemEditDialog } from '~/components/dialogs/envelope-item-edit-dialog';
import { EnvelopeRecipientSelector } from './envelope-recipient-selector';

type EnvelopeEditorMobileDocumentRowProps = {
  canEditDocument: boolean;
  placementLabel: string | null;
  showPlacementRecipient: boolean;
  action: ReactNode;
};

export const EnvelopeEditorMobileDocumentRow = ({
  canEditDocument,
  placementLabel,
  showPlacementRecipient,
  action,
}: EnvelopeEditorMobileDocumentRowProps) => {
  const { t } = useLingui();
  const { envelope, editorConfig, editorFields } = useCurrentEnvelopeEditor();
  const { currentEnvelopeItem, envelopeItems, setCurrentEnvelopeItem } = useCurrentEnvelopeRender();

  if (!currentEnvelopeItem) {
    return null;
  }

  const canSwitchDocument = envelopeItems.length > 1;
  const hasMenu = canSwitchDocument || canEditDocument;
  const documentInfo = (
    <>
      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-green-100 font-medium text-green-700 text-xs dark:bg-green-400/15 dark:text-green-400">
        {envelopeItems.findIndex((item) => item.id === currentEnvelopeItem.id) + 1}
      </span>
      <span className="min-w-0 text-left">
        <span className="flex items-center gap-1">
          <span className="truncate font-medium text-sm">{currentEnvelopeItem.title}</span>
          {hasMenu && <ChevronDownIcon className="size-3.5 shrink-0" />}
        </span>
        <span className="block text-muted-foreground text-xs">
          <Plural
            value={editorFields.localFields.filter((field) => field.envelopeItemId === currentEnvelopeItem.id).length}
            one="1 Field"
            other="# Fields"
          />
        </span>
      </span>
    </>
  );

  return (
    <fieldset
      aria-label={t`Active document`}
      onMouseUp={(event) => event.stopPropagation()}
      className="mx-2 mt-3 flex min-h-[60px] min-w-0 shrink-0 items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-2.5 py-1.5 text-green-900 md:hidden dark:border-green-400/30 dark:bg-green-400/10 dark:text-green-400"
    >
      {placementLabel ? (
        <div className="min-w-0 flex-1">
          <div role="status" className="font-medium text-sm leading-tight">
            <Trans>Tap the page to place “{placementLabel}”</Trans>
          </div>
          {showPlacementRecipient && (
            <EnvelopeRecipientSelector
              selectedRecipient={editorFields.selectedRecipient}
              onSelectedRecipientChange={(recipient) => editorFields.setSelectedRecipient(recipient.id)}
              recipients={envelope.recipients}
              fields={envelope.fields}
              className="mt-0.5 h-6 max-w-full gap-1 border-0 bg-transparent p-0 text-xs shadow-none hover:bg-transparent [&_svg]:ml-0 [&_svg]:size-3"
            />
          )}
        </div>
      ) : hasMenu ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-sm">
              {documentInfo}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="start"
            collisionPadding={8}
            className="max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[calc(100vw-1rem)] overflow-y-auto"
          >
            {canSwitchDocument && (
              <DropdownMenuRadioGroup value={currentEnvelopeItem.id} onValueChange={setCurrentEnvelopeItem}>
                {envelopeItems.map((item) => (
                  <DropdownMenuRadioItem key={item.id} value={item.id}>
                    <span className="wrap-anywhere min-w-0">{item.title}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            )}
            {canSwitchDocument && canEditDocument && <DropdownMenuSeparator />}
            {canEditDocument && (
              <EnvelopeItemEditDialog
                envelopeItem={currentEnvelopeItem}
                allowConfigureTitle={editorConfig.envelopeItems?.allowConfigureTitle ?? false}
                trigger={
                  <DropdownMenuItem onSelect={(event) => event.preventDefault()}>
                    <PencilIcon className="mr-2 size-4" />
                    <Trans>Edit document</Trans>
                  </DropdownMenuItem>
                }
              />
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">{documentInfo}</div>
      )}
      {action}
    </fieldset>
  );
};
