# Security controls and login telemetry

Security rules apply to the app named in X-App-Id. The service does not provide client-facing endpoints for reading audit logs, inspecting login attempts, clearing lockouts, or editing security rules.

## Login controls

- Login IP allow/deny rules are checked for the selected app. A denied network returns 403 with code IP_RULE_DENIED.
- Failed attempts are counted using an app-local keyed digest of the normalized identifier, so email and username attempts for the same account share a counter.
- Five failed password attempts within 15 minutes create a 15-minute lockout. During an active lock, login returns the same generic 401 used for incorrect credentials.
- A successful login resets the current counting window. Unknown identifiers are stored as keyed digests, not raw identifiers.
- Lockout state in one app does not affect the separate account in another app.

## Registration controls

Registration checks the app's IP rules and email-domain rules before creating the account.

| HTTP status | Error code | Meaning |
| --- | --- | --- |
| 403 | IP_RULE_DENIED | The request IP is denied or fails the active allow list. |
| 403 | EMAIL_DOMAIN_RULE_DENIED | The email domain is denied or fails the active allow list. |
| 503 | — | Security-rule storage was unavailable, so the request was not allowed to continue. |

Deny rules take precedence. When an app has active allow rules, the request must match one. Email-domain matching uses the normalized exact domain.

## Rule management and telemetry

Developers manage app-specific IP and email-domain rules through the security-rules command. These rules remain separated by app. There is no per-app policy table and no rule-management API for consuming clients.

Audit records, failed logins, lockouts, device recognition, and security events are stored internally. This service does not expose API endpoints to search or edit those records.
