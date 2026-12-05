export const EVENT_CATALOG = [
  {
    name: 'user.created',
    description: 'An app-local user account was created.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.email.verified',
    description: 'An app-local account verified its email address.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.email.changed',
    description: 'An app-local account changed its verified email address.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.username.changed',
    description: 'An app-local account changed its username.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.password.changed',
    description: 'An app-local account changed its password.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.deleted',
    description: 'An app-local account was self-deleted.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.restored',
    description: 'An eligible app-local account was restored.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'session.created',
    description: 'A session was created after a successful login.',
    payloadFields: ['sessionId', 'userId'],
  },
  {
    name: 'session.revoked',
    description: 'A session for an app-local account was revoked.',
    payloadFields: ['sessionId', 'userId', 'reason'],
  },
] as const;

export const DOMAIN_EVENT_TYPES = EVENT_CATALOG.map(({ name }) => name);
export type DomainEventType = (typeof EVENT_CATALOG)[number]['name'];
