# Events and webhook subscriptions

## Current delivery status

The service writes domain events and matching pending webhook-delivery rows in the same database transaction as the identity change. Developers provision an app's HTTPS receiver and subscriptions with:

~~~sh
make webhook-endpoints ENDPOINTS_FILE=docs/examples/webhook-endpoints.example.json
~~~

Outbound HTTP delivery and retry handling are not implemented yet. A configured receiver does not currently receive requests. Do not rely on webhook delivery until a delivery worker is added.

Events are app-scoped. An endpoint is associated with one app and receives only that app's event records. Payloads do not contain credentials, access tokens, refresh tokens, challenge proofs, or raw login identifiers.

## Supported event names

The service keeps the supported event names in the TypeScript `DOMAIN_EVENT_TYPES` constant. Names are case-sensitive. Event publishing and webhook endpoint configuration reject names that are not in that constant before writing to PostgreSQL. Add new names in `src/modules/events/event-types.ts` when introducing a new event.

| Event name | Emitted when | Payload fields |
| --- | --- | --- |
| user.created | An app-local user account is created. | userId, source |
| user.email.verified | An app-local account verifies its email. | userId, source |
| user.email.changed | An app-local account changes its verified email. | userId, source |
| user.username.changed | An app-local account changes its username. | userId, source |
| user.password.changed | An app-local account changes its password. | userId, source |
| user.deleted | An app-local account is self-deleted. | userId, source |
| user.restored | An eligible app-local account is restored. | userId, source |
| session.created | A successful login creates a session. | sessionId, userId |
| session.revoked | A session is revoked. | sessionId, userId, reason |

There are no app-access-granted or app-access-revoked events because an account belongs to exactly one app and membership grants are not stored.

Each event record has an event ID, exact event name, schema version, app ID, aggregate type and ID, creation timestamp, and its listed payload. Subscriptions use exact case-sensitive event names; endpoint provisioning rejects unknown names in the command.

## Provision subscriptions

Put the supported names in an endpoint's subscriptions list in docs/examples/webhook-endpoints.example.json. Configure an HTTPS receiver and secret reference for your deployment, then run the command above after migrations and app bootstrap. Provisioning stores endpoint configuration and pending delivery rows only; it does not send HTTP requests yet.
