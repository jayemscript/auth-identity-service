export const DOMAIN_EVENT_TYPES = [
  'user.created',
  'user.email.verified',
  'user.email.changed',
  'user.username.changed',
  'user.password.changed',
  'user.deleted',
  'user.restored',
  'user.mfa.totp.recovered',
  'session.created',
  'session.revoked',
] as const;

export type DomainEventType = (typeof DOMAIN_EVENT_TYPES)[number];

const domainEventTypeSet: ReadonlySet<string> = new Set(DOMAIN_EVENT_TYPES);

export function isDomainEventType(value: unknown): value is DomainEventType {
  return typeof value === 'string' && domainEventTypeSet.has(value);
}
