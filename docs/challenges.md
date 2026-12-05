# Headless identity challenges

Challenges are framework-independent REST workflows. The consuming app's trusted backend receives the proof in the issue response and owns delivery and any confirmation page. Postman can act as that trusted caller while testing. The service does not require a BFF, browser framework, email provider, or callback receiver.

## S01 identity challenges

S01 establishes the challenge engine and implements email verification, password reset, email and username changes, self-deletion, and eligible account recovery. Each proof exchanges once for a short-lived action token. The token authorizes one app, purpose, user, grant, target, account version, and original session where required.

The flow has three steps: **issue** prepares a challenge, **verify** exchanges its proof for an action token, and **apply** makes the requested change. “Challenge issuance accepted” means only that the request was accepted; “Challenge proof verified” means only that the proof matched. Account data changes during the apply step.

OTP digests and attempt counts live in PostgreSQL. Token proofs and one-use action tokens live as keyed digests in bounded process memory, so token methods require one running service instance and are lost on restart. Durable account, grant, credential, audit, and event changes use PostgreSQL transactions and current account state checks. Legacy challenge history remains after old proof digests are cleared.

See the [S01 specification](challenges/S01-identity-challenges.md) for API contracts, business rules, data model, migration, policy setup, and the complete Postman walkthrough.

## Later implementation sessions

- [S02 authentication challenges](challenges/S02-authentication-challenges.md)
- [S03 MFA challenges](challenges/S03-mfa-challenges.md)
- [S04 invitation challenges](challenges/S04-invitation-challenges.md)
- [S05 security alerts](challenges/S05-security-alerts.md)

Each later session depends on the earlier S01 foundation and is reviewed and verified separately.
