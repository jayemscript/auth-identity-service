import { BadRequestException } from '@nestjs/common';
import { DOMAIN_EVENT_TYPES, isDomainEventType } from '../../../src/modules/events/event-types';
import { PublishDomainEventService } from '../../../src/modules/events/services/publish-domain-event.service';
import { validateWebhookEventSubscriptions } from '../../../src/modules/events/webhook-endpoint-validation';

describe('domain event type validation', () => {
  it('accepts every supported event name with exact case', () => {
    for (const eventType of DOMAIN_EVENT_TYPES)
      expect(isDomainEventType(eventType)).toBe(true);
    expect(isDomainEventType('User.created')).toBe(false);
    expect(isDomainEventType('user.unknown')).toBe(false);
  });

  it('publishes a supported event and queues matching webhook deliveries', async () => {
    const manager = { query: jest.fn().mockResolvedValue([]) };
    const publisher = new PublishDomainEventService();

    await expect(publisher.execute(manager as never, {
      applicationId: 'app-id',
      eventType: 'user.created',
      aggregateType: 'user',
      aggregateId: 'user-id',
      payload: { userId: 'user-id', source: 'registration' },
    })).resolves.toMatchObject({ eventType: 'user.created', version: 1 });

    expect(manager.query).toHaveBeenCalledTimes(2);
    expect(manager.query.mock.calls[0][0]).toContain('INSERT INTO events.domain_events');
    expect(manager.query.mock.calls[1][0]).toContain('INSERT INTO events.webhook_deliveries');
  });

  it('rejects an unsupported event before publishing writes to PostgreSQL', async () => {
    const manager = { query: jest.fn() };
    const publisher = new PublishDomainEventService();

    await expect(publisher.execute(manager as never, {
      applicationId: 'app-id',
      eventType: 'user.unknown',
      aggregateType: 'user',
      aggregateId: 'user-id',
      payload: { userId: 'user-id' },
    } as never)).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.query).not.toHaveBeenCalled();
  });

  it('validates webhook subscriptions in the command before database setup', () => {
    expect(() => validateWebhookEventSubscriptions(
      ['user.created', 'session.revoked'],
      'primary',
    )).not.toThrow();
    expect(() => validateWebhookEventSubscriptions(['User.created'], 'primary'))
      .toThrow('Endpoint primary has an unsupported event subscription.');
  });
});
