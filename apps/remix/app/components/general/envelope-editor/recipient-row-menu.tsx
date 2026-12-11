import { RECIPIENT_ROLES_DESCRIPTION } from '@documenso/lib/constants/recipient-roles';
import {
  getRecipientRoleOptions,
  type RecipientRoleOptionsConfig,
} from '@documenso/ui/components/recipient/recipient-role-options';
import { Button } from '@documenso/ui/primitives/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@documenso/ui/primitives/dropdown-menu';
import { ROLE_ICONS } from '@documenso/ui/primitives/recipient-role-icons';
import { Trans, useLingui } from '@lingui/react/macro';
import type { RecipientRole } from '@prisma/client';
import { CheckIcon, ChevronDownIcon, TrashIcon } from 'lucide-react';

type RecipientRowMenuProps = {
  signerIndex: number;
  role: RecipientRole;
  roleOptions: RecipientRoleOptionsConfig;
  disabled: boolean;
  onRoleChange: (role: RecipientRole) => void;
  onRemove?: () => void;
};

export const RecipientRowMenu = ({
  signerIndex,
  role,
  roleOptions,
  disabled,
  onRoleChange,
  onRemove,
}: RecipientRowMenuProps) => {
  const { t } = useLingui();

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button
          type="button"
          variant="ghost"
          className="col-start-2 row-start-1 -ms-1.5 @xl/recipients:hidden h-11 w-fit max-w-full justify-start gap-1.5 px-1.5 data-[state=open]:bg-accent"
        >
          {ROLE_ICONS[role]}
          <span className="truncate">
            <Trans>Recipient {signerIndex + 1}</Trans>
            <span className="sr-only">, {t(RECIPIENT_ROLES_DESCRIPTION[role].roleName)}</span>
          </span>
          <ChevronDownIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="start"
        alignOffset={6}
        collisionPadding={8}
        hideWhenDetached
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-56 overflow-y-auto"
      >
        <DropdownMenuGroup aria-label={t`Role`}>
          {getRecipientRoleOptions(roleOptions).map((option) => (
            <DropdownMenuItem
              key={option.value}
              role="menuitemradio"
              aria-checked={option.value === role}
              disabled={disabled || option.disabled}
              className="min-h-11 gap-2"
              onSelect={() => {
                if (option.value !== role) {
                  onRoleChange(option.value);
                }
              }}
            >
              {ROLE_ICONS[option.value]}
              {t(option.label)}
              {option.value === role && <CheckIcon aria-hidden="true" className="ms-auto size-4" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>

        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={disabled}
              onSelect={onRemove}
              className="min-h-11 gap-2 text-red-700 focus:text-red-700 dark:text-red-400 dark:focus:text-red-400"
            >
              <TrashIcon aria-hidden="true" className="size-4" />
              <Trans>Remove recipient</Trans>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
