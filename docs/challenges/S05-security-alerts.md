# S05 · Security alerts

**Status:** Proposed specification  
**Purpose:** Publish authenticated alerts for new-device login and dormant-account reactivation. No user action or proof redemption is required.  
**Dependencies:** S02 session finalizer and device recognition, per-grant login timestamps, event outbox, authenticated webhook delivery.

## Current behavior and target

Successful login records app-scoped device recognition and queues a session-created event. The event module stores domain events and pending webhook rows but has no HTTP delivery worker. The user has a global first-login timestamp, not per-app activity. New-device policy values exist without alert dispatch.

After a session finalizes, publish a security alert only when a device is first seen for that app/user or an app grant becomes active after the configured dormant interval. Lock and update per-grant activity in the session transaction to avoid duplicate reactivation alerts. The identity service authenticates the event. The consuming backend decides how to notify the user or administrators.

## API and event contract

Insert event and delivery rows in the same transaction as session finalization. A worker sends the event with HMAC-SHA-256 over the exact serialized request body and app endpoint secret. Headers carry event ID, app ID, type, schema version, and timestamp. Receiver compares signatures in constant time, checks timestamp freshness, and deduplicates event ID. Retry transient failures with bounded timeout and backoff using the same event ID. Keep pending rows if the worker is down. Delivery is at least once. A 2xx response acknowledges delivery. Retry 429 and 5xx responses with bounded exponential backoff and the same event ID. Treat other 4xx responses as permanent endpoint errors and mark them dead for operator review. Enforce a request timeout and maximum attempt count. Signature or timestamp failure at the receiver returns 401 and does not trigger business processing.

| Event | Trigger | Payload fields |
| --- | --- | --- |
| security.alert.new_device | Successful session creates the first device record for app/user | alertId, appId, userId, sessionId, occurredAt |
| security.alert.dormant_reactivation | Successful login after app-specific inactivity threshold | alertId, appId, userId, sessionId, occurredAt, dormantSince, inactivityDays |

Do not include email, phone, IP, device hash, OTP, proof, or raw user agent. The consumer resolves its own contacts from app-scoped user ID and routes new-device alerts to the user and dormant reactivation to configured user/admin recipients. Do not send email or SMS from the identity service.

## Business rules

Only a committed successful session can produce an alert. Failed login, pending device verification, pending MFA, denied grant, approval failure, IP denial, or session-cap rejection produces none. Device ID is a recognition key, not an authenticator.

During finalization, lock the app grant and read last_successful_login_at. A positive configured threshold produces one reactivation event if the previous value is older than the threshold. A missing prior successful login does not count as dormant. Update the timestamp in the same transaction. App A activity cannot suppress App B's alert. A unique device digest prevents duplicate first-seen events during concurrent login.

Add a default-off app threshold. A value of zero disables dormant alerts. Persist outbox state for retries and terminal failure. If no endpoint subscribes, retain event by existing retention policy. Never send unsigned events.

## ERD

Existing grant, device, event, endpoint, and delivery records remain normalized.

~~~mermaid
erDiagram
  USERS ||--o{ USER_APPLICATION_ACCESS : has
  USERS ||--o{ USER_DEVICES : recognized_as
  APPLICATIONS ||--o{ USER_APPLICATION_ACCESS : grants
  APPLICATIONS ||--o{ USER_DEVICES : scopes
  APPLICATIONS ||--o{ WEBHOOK_ENDPOINTS : owns
  WEBHOOK_ENDPOINTS ||--o{ WEBHOOK_DELIVERIES : receives
  DOMAIN_EVENTS ||--o{ WEBHOOK_DELIVERIES : queues
  USER_APPLICATION_ACCESS {
    uuid id PK
    text user_id FK
    uuid application_id FK
    timestamptz last_successful_login_at
  }
  USER_DEVICES {
    uuid id PK
    text user_id FK
    uuid application_id FK
    bytea device_hash
    timestamptz first_seen_at
    timestamptz last_seen_at
  }
  DOMAIN_EVENTS {
    uuid id PK
    uuid application_id FK
    text event_type
    text aggregate_id
    jsonb payload
  }
  WEBHOOK_ENDPOINTS {
    uuid id PK
    uuid application_id FK
    text endpoint_key
    text secret_reference
    boolean is_active
  }
  WEBHOOK_DELIVERIES {
    uuid id PK
    uuid application_id FK
    uuid endpoint_id FK
    uuid event_id FK
    text status
    integer attempt_count
    timestamptz next_attempt_at
  }
~~~

## Constraints and migration

Add last_successful_login_at to the user/app grant. Use the existing unique app/user/device digest and unique endpoint/event delivery constraint. Add both alert event types to TypeScript catalog and **events.event_catalog** in a forward migration before endpoint subscription. Store the default-off dormancy threshold in validated app JSON. Do not add challenge configuration to the database policy catalog. Implement a worker for pending outbox rows with secret resolution, signature, timeout, bounded retry/backoff, attempt count, and terminal status. No challenge proof table is needed.

## Postman walkthrough

Use a disposable app/user, app credential, subscribed endpoint, and test receiver with secret in a protected Postman variable.

1. Sign in from a new device. Verify one session and one signed event.
2. Replay captured event and confirm consumer deduplication. Alter body or timestamp and verify rejection.
3. Sign in again from same device and confirm no duplicate new-device event. Race first sign-in and check one event.
4. Backdate one app grant, set a test threshold, and sign in. Confirm one dormant event. Repeat login and verify it is not emitted again. Verify a second app has an independent timestamp.
5. Stop receiver and verify pending retry reuses event ID. Restore receiver and verify delivery. Confirm denied and pending auth flows emit no success alert.

## References

[Events and webhook subscriptions](../api/07-events-and-webhooks.md) · [Rate-limiting implementation](../../src/modules/rate-limiter/rate-limit.service.ts) · [OWASP logging guidance](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)







