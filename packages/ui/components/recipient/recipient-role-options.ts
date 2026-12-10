import type { MessageDescriptor } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { RecipientRole } from '@prisma/client';

export type RecipientRoleOptionsConfig = {
  hideAssistantRole?: boolean;
  hideCCerRole?: boolean;
  hideViewerRole?: boolean;
  hideApproverRole?: boolean;
  isAssistantEnabled?: boolean;
};

export type RecipientRoleOption = {
  value: RecipientRole;
  label: MessageDescriptor;
  description: MessageDescriptor;
  disabled?: boolean;
};

export const getRecipientRoleOptions = ({
  hideAssistantRole,
  hideCCerRole,
  hideViewerRole,
  hideApproverRole,
  isAssistantEnabled = true,
}: RecipientRoleOptionsConfig): RecipientRoleOption[] =>
  [
    {
      value: RecipientRole.SIGNER,
      label: msg`Needs to sign`,
      description: msg`The recipient is required to sign the document for it to be completed.`,
    },
    {
      value: RecipientRole.APPROVER,
      label: msg`Needs to approve`,
      description: msg`The recipient is required to approve the document for it to be completed.`,
      hidden: hideApproverRole,
    },
    {
      value: RecipientRole.VIEWER,
      label: msg`Needs to view`,
      description: msg`The recipient is required to view the document for it to be completed.`,
      hidden: hideViewerRole,
    },
    {
      value: RecipientRole.CC,
      label: msg`Receives copy`,
      description: msg`The recipient is not required to take any action and receives a copy of the document after it is completed.`,
      hidden: hideCCerRole,
    },
    {
      value: RecipientRole.ASSISTANT,
      label: msg`Can prepare`,
      description: isAssistantEnabled
        ? msg`The recipient can prepare the document for later signers by pre-filling suggest values.`
        : msg`Assistant role is only available when the document is in sequential signing mode.`,
      hidden: hideAssistantRole,
      disabled: !isAssistantEnabled,
    },
  ]
    .filter((option) => !option.hidden)
    .map(({ hidden: _hidden, ...option }) => option);
