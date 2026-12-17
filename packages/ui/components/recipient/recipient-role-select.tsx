import { ROLE_ICONS } from '@documenso/ui/primitives/recipient-role-icons';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@documenso/ui/primitives/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@documenso/ui/primitives/tooltip';
import { useLingui } from '@lingui/react/macro';
import type { RecipientRole } from '@prisma/client';
import type { SelectProps } from '@radix-ui/react-select';
import { InfoIcon } from 'lucide-react';
import { forwardRef } from 'react';

import { getRecipientRoleOptions, type RecipientRoleOptionsConfig } from './recipient-role-options';

export type RecipientRoleSelectProps = SelectProps & RecipientRoleOptionsConfig;

export const RecipientRoleSelect = forwardRef<HTMLButtonElement, RecipientRoleSelectProps>(
  ({ hideAssistantRole, hideCCerRole, hideViewerRole, hideApproverRole, isAssistantEnabled, ...props }, ref) => {
    const { t } = useLingui();
    const options = getRecipientRoleOptions({
      hideAssistantRole,
      hideCCerRole,
      hideViewerRole,
      hideApproverRole,
      isAssistantEnabled,
    });

    return (
      <Select {...props}>
        <SelectTrigger ref={ref} className="w-[50px] bg-background p-2" title={props.value}>
          {/* eslint-disable-next-line @typescript-eslint/consistent-type-assertions */}
          {ROLE_ICONS[props.value as RecipientRole]}
        </SelectTrigger>

        <SelectContent align="end">
          {options.map(({ value, label, description, disabled }) => (
            <SelectItem
              key={value}
              value={value}
              disabled={disabled}
              className={disabled ? 'cursor-not-allowed opacity-50 data-[disabled]:pointer-events-auto' : undefined}
            >
              <div className="flex items-center">
                <div className="flex w-[150px] items-center">
                  <span className="mr-2">{ROLE_ICONS[value]}</span>
                  {t(label)}
                </div>
                <Tooltip>
                  <TooltipTrigger>
                    <InfoIcon className="h-4 w-4" />
                  </TooltipTrigger>
                  <TooltipContent className="z-9999 max-w-md p-4 text-foreground">
                    <p>{t(description)}</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  },
);

RecipientRoleSelect.displayName = 'RecipientRoleSelect';
