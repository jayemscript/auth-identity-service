export const EVENT_CATALOG = [
  {
    name: 'user.created',
    description: 'A user account and its initial app access grant were created.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.app_access.granted',
    description: 'App access was granted or restored for a user.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.app_access.revoked',
    description: 'A user’s app access was revoked.',
    payloadFields: ['userId'],
  },
  {
    name: 'user.email.verified',
    description: 'A user verified an email address for an app grant.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.email.changed',
    description: 'A user changed their verified email address.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.username.changed',
    description: 'A user changed their username.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.password.changed',
    description: 'A user changed their password.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.deleted',
    description: 'A user self-deleted their identity.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'user.restored',
    description: 'A user restored an eligible identity or app grant.',
    payloadFields: ['userId', 'source'],
  },
  {
    name: 'session.created',
    description: 'A session was created after a successful login.',
    payloadFields: ['sessionId', 'userId'],
  },
  {
    name: 'session.revoked',
    description: 'A session was revoked by logout, an administrator, or app access revocation.',
    payloadFields: ['sessionId', 'userId', 'reason'],
  },
] as const;

export const DOMAIN_EVENT_TYPES = EVENT_CATALOG.map(({ name }) => name);
export type DomainEventType = (typeof EVENT_CATALOG)[number]['name'];
