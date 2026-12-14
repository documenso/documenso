export const WEBHOOK_VERSION = {
  V1: 1,
  V2: 2,
} as const;

/**
 * Version 2 event types are stored as strings so a new event needs no database migration.
 *
 * A type is never changed in a breaking way once released. Publish a new type instead.
 */
export const WEBHOOK_V2_EVENT_TYPE = {
  RECIPIENT_EXTERNAL_2FA_REQUESTED: 'recipient.external_2fa_requested',
} as const;

export type TWebhookV2EventType = (typeof WEBHOOK_V2_EVENT_TYPE)[keyof typeof WEBHOOK_V2_EVENT_TYPE];

/**
 * Event types that only one webhook per team can subscribe to.
 *
 * Each delivery makes the receiver act for a waiting person, so a second subscriber would act twice.
 */
export const WEBHOOK_V2_SINGLE_SUBSCRIBER_EVENT_TYPES: TWebhookV2EventType[] = [
  WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED,
];

export type TWebhookV2EventData = {
  [WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED]: {
    envelopeId: string;
    recipientId: number;
    code: string;
    expiresAt: string;
  };
};

/**
 * Fields that hold a credential. The webhook logs store the request with these values replaced.
 */
export const WEBHOOK_V2_REDACTED_FIELDS: {
  [T in TWebhookV2EventType]: (keyof TWebhookV2EventData[T] & string)[];
} = {
  [WEBHOOK_V2_EVENT_TYPE.RECIPIENT_EXTERNAL_2FA_REQUESTED]: ['code'],
};

export type TWebhookV2Event<T extends TWebhookV2EventType = TWebhookV2EventType> = {
  /**
   * Identifies the event. Stays the same when the event is delivered more than once.
   */
  id: string;
  type: T;
  /**
   * When the event happened, as an ISO 8601 string. The `webhook-timestamp` header holds the time of the delivery attempt.
   */
  timestamp: string;
  data: TWebhookV2EventData[T];
};
