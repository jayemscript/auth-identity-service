# S05 · Security alerts

**Status:** Proposed follow-on.
**Dependencies:** S02 session finalizer, S01 app-local users, security device records, and the event outbox.

## Scope

Publish signed, app-scoped alerts after a successful new-device login or dormant-account reactivation. Alerts need no user action or challenge proof. The consuming backend decides how to notify its user or administrators. The identity service does not send email or SMS and does not add a messaging module.

Each app-local account has its own login history and recognized devices. Activity in Merchant cannot suppress an alert for a separate Customer account, even when both accounts represent the same person.

## Current behavior and proposed behavior

| Area | Current behavior | S05 behavior |
| --- | --- | --- |
| Device recognition | Login records a device under application ID and local user ID. First recognition writes a security event. | A first-seen device also produces one signed security alert event after successful login. |
| Dormancy | The account has a first-login timestamp, but no last-successful-login alert rule. | Compare the app-local account's last successful login under lock. A successful login after 90 days of inactivity produces one alert and advances the timestamp. |
| Delivery | Events and webhook delivery rows can be written, but a delivery worker is not part of the current flow. | A worker delivers signed app-scoped events with retries and stable event IDs. |
| Notification | The identity service has no notification sender. | The consuming backend resolves the app-local user and routes alerts to the user or its administrators. |

A missing previous successful login does not count as dormant. Failed or rejected sign-in must not produce an alert.

## Event contract

| Event | Trigger | Payload |
| --- | --- | --- |
| security.alert.new_device | A successful login first registers a device for that app-local user. | alertId, appId, userId, sessionId, occurredAt |
| security.alert.dormant_reactivation | A successful login follows at least 90 days without a successful login for that app-local user. | alertId, appId, userId, sessionId, occurredAt, dormantSince, inactivityDays |

Do not include email, phone, IP address, device hash, raw user agent, OTP, proof, or tokens. The receiving app looks up the user by its app-local user ID.

The sender signs the exact serialized body with HMAC-SHA-256 using the configured endpoint secret. Include event ID, app ID, event type, schema version, and timestamp headers. Receivers compare signatures in constant time, enforce timestamp freshness, and deduplicate by event ID. Delivery is at least once. Retry transient failures with bounded backoff and the same event ID; mark permanent failures for operator review. Never send unsigned events.

## Business rules

- Write the alert event and delivery rows in the same transaction as successful session finalization.
- Only a committed, successful session can produce an alert. Failed credentials, unverified email, account restrictions, blocked IP, and rejected sign-in produce none.
- Lock the app-local user row while comparing and updating last-successful-login time. Concurrent returning logins then publish only one dormant alert.
- Use the app-local unique device digest so concurrent first logins publish only one new-device alert.
- Apply the same 90-day dormancy period to every app. Do not add app policy entries or credential scopes.
- Alert delivery failure does not roll back sign-in. Retry the outbox record; let the consumer deduplicate the stable event ID.
- The app owns delivery to the user and any administrator routing. No SMTP, SMS, or message delivery is added to this service.

## ERD

~~~mermaid
erDiagram
  APPLICATION ||--o{ USER : owns
  USER ||--o{ USER_DEVICE : recognizes
  APPLICATION ||--o{ USER_DEVICE : scopes
  APPLICATION ||--o{ DOMAIN_EVENT : records
  APPLICATION ||--o{ WEBHOOK_ENDPOINT : configures
  WEBHOOK_ENDPOINT ||--o{ WEBHOOK_DELIVERY : receives
  DOMAIN_EVENT ||--o{ WEBHOOK_DELIVERY : queues

  USER {
    text id PK
    uuid application_id FK
    citext email
    timestamptz last_successful_login_at
  }
  USER_DEVICE {
    uuid id PK
    uuid application_id FK
    text user_id FK
    bytea device_hash
    timestamptz first_seen_at
    timestamptz last_seen_at
  }
  DOMAIN_EVENT {
    uuid id PK
    uuid application_id FK
    text event_type
    text aggregate_id
    jsonb payload
  }
  WEBHOOK_ENDPOINT {
    uuid id PK
    uuid application_id FK
    text endpoint_key
    text secret_reference
    boolean is_active
  }
  WEBHOOK_DELIVERY {
    uuid id PK
    uuid application_id FK
    uuid endpoint_id FK
    uuid event_id FK
    text status
    integer attempt_count
    timestamptz next_attempt_at
  }
~~~

## Migration and constraints

Add last_successful_login_at to identity.users and add both event types to the TypeScript `DOMAIN_EVENT_TYPES` constant in `src/modules/events/event-types.ts`. Keep the existing composite app/user device reference and unique app/user/device digest. Keep one delivery per endpoint/event pair. Add a worker that claims pending outbox rows safely and records retry or terminal state. Do not add a policy table, grant table, scope table, or challenge proof storage for alerts.

## Postman walkthrough

Use one app credential and two app-local accounts representing the same test person.

1. Sign in with a new device and confirm one new-device event is queued for that app-local user.
2. Repeat from the same device and confirm no duplicate first-seen alert.
3. Backdate one local account's last successful login by 91 days. Sign in and confirm one dormant-reactivation alert.
4. Sign in again and confirm the timestamp prevents a duplicate dormant alert.
5. Sign in to the other app-local account and confirm its history and alerts are independent.
6. Simulate receiver outage, then restore it. Confirm delivery retries reuse the original event ID and duplicate delivery is safely ignored.

## References

[S02 authentication challenges](./S02-authentication-challenges.md) · [Events and webhook subscriptions](../api/07-events-and-webhooks.md) · [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)

