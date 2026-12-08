import { isDomainEventType } from './event-types';

export function validateWebhookEventSubscriptions(
  subscriptions: unknown,
  endpointKey: string,
): void {
  if (
    !Array.isArray(subscriptions) ||
    subscriptions.some((event) => !isDomainEventType(event))
  )
    throw new Error(`Endpoint ${endpointKey} has an unsupported event subscription.`);
}
