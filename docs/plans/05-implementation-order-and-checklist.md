# Implementation order and acceptance

## Fresh database setup

1. Create a fresh PostgreSQL database. The current two baseline migrations replace the old migration chain and do not upgrade a database that already ran it.
2. Apply both migrations.
3. Run bootstrap_apps, then bootstrap_users.
4. Issue a replacement app key only when rotation is needed.

## App-local identity acceptance

- The same email and username can register in two apps and receive different user IDs and passwords.
- Each account must verify its own email before login.
- Registration and login reject a credential paired with the wrong app.
- Password reset, email/username change, deletion, recovery, and session revocation stay within the selected app.
- A deleted account's email and username remain reserved in its app for eligible recovery.
- The app-access route checks only the local account owned by the calling app.

## Challenge acceptance

Issue → verify → apply requires the app credential and can be exercised directly in Postman. The issue response returns the proof to the trusted caller; no SMTP, messaging module, BFF, callback receiver, or test-only endpoint is required. Tests cover invalid binding, expiry, replay, one-use action tokens, and failure/fallback behavior. Manual Postman testing covers app isolation and domain outcomes.

## Session and credential acceptance

- Keep at most three active sessions per app-local account; the fourth login revokes the least recently refreshed one.
- Keep 15-minute access tokens, seven-day idle sessions, a 30-day hard lifetime, and refresh reuse detection.
- Rotating the one app credential commits the replacement and revokes the old key atomically.
- App keys work only with their own app. The deployment key is limited to /health.
- IP and email-domain rules remain app-specific; no application policy catalog or credential scope model exists.
