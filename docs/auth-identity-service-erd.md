# Auth and Identity Service · Current data model

## Account isolation

Every user row belongs to exactly one registered application. Accounts with the same email or username in different apps are different identities with different IDs, password credentials, verification state, and sessions. The service does not link these accounts or provide SSO.

The application ID is included in identity lookups and app-owned foreign keys. Account mutation, recovery, deletion, and session revocation are limited to the app-local user. Business roles and permissions remain in the consuming application.

~~~mermaid
erDiagram
  APPLICATION ||--o{ APPLICATION_CREDENTIAL : authenticates
  APPLICATION ||--o{ USER : owns
  USER ||--o| PASSWORD_CREDENTIAL : uses
  USER ||--|| USER_CONFIG : has
  USER ||--o{ SESSION : opens
  USER ||--o{ OTP_CHALLENGE : verifies
  APPLICATION ||--o{ USER_DEVICE : scopes
  USER ||--o{ USER_DEVICE : recognizes
  APPLICATION ||--o{ DOMAIN_EVENT : records
  DOMAIN_EVENT ||--o{ WEBHOOK_DELIVERY : queues

  APPLICATION {
    uuid id PK
    citext slug UK
    text name
    text client_type
    text status
  }
  APPLICATION_CREDENTIAL {
    text id PK
    uuid application_id FK
    char secret_hash
    timestamptz revoked_at
  }
  USER {
    text id PK
    uuid application_id FK
    citext email
    citext username
    boolean email_verified
    bigint credential_version
    timestamptz deleted_at
  }
  PASSWORD_CREDENTIAL {
    text id PK
    text user_id FK
    text provider_id
    text password_hash
  }
  USER_CONFIG {
    uuid id PK
    text user_id FK
    text status
    boolean is_banned
  }
  SESSION {
    text id PK
    uuid application_id FK
    text user_id FK
    timestamptz expires_at
    timestamptz hard_expires_at
    timestamptz revoked_at
  }
  OTP_CHALLENGE {
    text challenge_id PK
    uuid application_id FK
    text user_id FK
    text purpose
    text proof_digest
    timestamptz expires_at
  }
  USER_DEVICE {
    uuid id PK
    uuid application_id FK
    text user_id FK
    bytea device_hash
  }
  DOMAIN_EVENT {
    uuid id PK
    uuid application_id FK
    text event_type
    text aggregate_id
  }
  WEBHOOK_DELIVERY {
    uuid id PK
    uuid application_id FK
    uuid endpoint_id FK
    uuid event_id FK
    text status
  }
~~~

## Core tables and constraints

| Table | Purpose and constraints |
| --- | --- |
| apps.applications | Registered REST client apps. Slugs are unique and app definitions are append-only. |
| apps.application_credentials | Stores a hash of the active app key. A partial unique index allows only one unrevoked credential per app. Rotation revokes the previous key and inserts a replacement in one transaction. |
| identity.users | One app-local account. A required application_id and unique (application_id, email) and (application_id, username) constraints allow duplicate identifiers across different apps while preventing duplicates inside one app. Soft-deleted identifiers remain reserved for eligible recovery. |
| identity.accounts | Stores the password credential for a local user. A partial unique index allows one credential-provider row per user. |
| identity.user_configs | Stores status, bans, and account creation metadata. |
| auth.sessions | Each row includes application_id and user_id. Composite foreign keys prevent a session from belonging to a different app than its user. |
| challenges.otp_challenges | Stores OTP digests, attempt count, expiry, purpose, target, and optional session binding. A unique app/purpose/user key allows one current OTP for each operation. |
| security.user_devices | Stores app-local device digests. Composite keys bind each device to its local user. |
| events.domain_events and events.webhook_deliveries | Store app-scoped event payloads and delivery state with a unique endpoint/event pair. Event names are checked against the service's TypeScript constant. |

Opaque token proofs and action tokens are stored only in bounded process memory. OTP values and raw tokens are not stored in PostgreSQL, logs, audit records, or events. The issue response returns the proof to the authenticated app backend or Postman caller. The identity service does not send email or SMS, build links, or implement a message-delivery module.

## Security rules

IP and email-domain allow/deny rules remain application-specific. Authentication settings, email verification, and session defaults are shared across apps. There are no app policy entries, credential scopes, or user-to-app membership grants.

Shared session defaults are three active sessions per local account, a 15-minute access token, a seven-day idle lifetime, a 30-day hard lifetime, and refresh-token reuse detection. Email verification is required before every account can sign in.

## Fresh database migration baseline

The repository now has two ordered baselines: the first creates apps, app-local users, credentials, and sessions; the second creates challenges, security, and events. This replaces the old migration history. It is intended for a fresh database and cannot upgrade a database that already ran the prior migration chain.

Apply migrations only after creating a fresh database. Do not run this baseline against an existing database containing the old schema or migration records.
