import { Trans } from '@lingui/react/macro';

import { Column, Img, Section, Text } from '../components';
import { getEmailAssetUrl } from '../utils/asset-url';
import { TemplateDocumentImage } from './template-document-image';

export interface TemplateDocumentRecipientSignedProps {
  documentName: string;
  recipientName: string;
  recipientEmail: string;
  phoneNextSigners?: string;
  assetBaseUrl: string;
}

export const TemplateDocumentRecipientSigned = ({
  documentName,
  recipientName,
  recipientEmail,
  phoneNextSigners,
  assetBaseUrl,
}: TemplateDocumentRecipientSignedProps) => {
  const recipientReference = recipientName || recipientEmail;

  return (
    <>
      <TemplateDocumentImage className="mt-6" assetBaseUrl={assetBaseUrl} />

      <Section>
        <Section className="mb-4">
          <Column align="center">
            <Text className="font-semibold text-base text-foreground">
              <Img
                src={getEmailAssetUrl(assetBaseUrl, 'static/completed.png')}
                className="-mt-0.5 mr-2 inline h-7 w-7 align-middle"
                alt=""
              />
              <Trans>Completed</Trans>
            </Text>
          </Column>
        </Section>

        <Text className="mb-0 text-center font-semibold text-foreground text-lg">
          <Trans>
            {recipientReference} has signed "{documentName}"
          </Trans>
        </Text>

        <Text className="mx-auto mt-1 mb-6 max-w-[80%] text-center text-base text-muted-foreground">
          <Trans>{recipientReference} has completed signing the document.</Trans>
        </Text>

        {phoneNextSigners && (
          <Text className="mx-auto mt-0 mb-6 max-w-[80%] text-center text-base text-muted-foreground">
            <Trans>
              Next to sign: {phoneNextSigners}. They're identified by a phone number and won't be notified, so share
              their signing link with them from the document page.
            </Trans>
          </Text>
        )}
      </Section>
    </>
  );
};

export default TemplateDocumentRecipientSigned;
