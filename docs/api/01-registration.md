# Registration

`POST {{baseUrl}}/v1/registration` creates an identity and an active grant for the app identified by `X-App-Id`. The app credential must include either `users:register` or `users:create`. The shared `API_KEY` fallback is also accepted.

`account.approval` is app-scoped and controls sign-in after registration. `auto_approve` permits login without email proof. `email_verification` allows account creation but blocks login in that app until its grant is verified. Set `email_verification.mode` to `managed` to use the S01 issue → verify → apply flow. The default `external` mode supports an authenticated `verifiedEmail` attestation during registration; the email verification PUT itself always requires a challenge action token. [S01 challenge specification](../challenges/S01-identity-challenges.md)

## Create an account

`POST {{baseUrl}}/v1/registration`

Headers: `X-API-Key: {{apiKey}}`, `X-App-Id: {{appSlug}}`, `Content-Type: application/json`.

```json
{
  "name": "Alex Rivera",
  "email": "alex@example.com",
  "username": "alex.rivera",
  "password": "ChangeMe123!",
  "phone": "+15551234567"
}
```

`username` and `phone` are optional. Password length is 8–128 characters. Registration can succeed with an unverified grant. In external verification mode, a backend that has verified the mailbox can also send `verifiedEmail` with the `users:verify-email` scope. The normalized address must match the submitted email. With managed verification, omit `verifiedEmail`, issue and verify an email challenge, then apply the action token to the grant after registration. The app's `account.approval` policy continues to determine whether an unverified grant may sign in.

App-scoped registration IP and email-domain rules are checked before an account is created. A denied network returns `403 Forbidden` with code `IP_RULE_DENIED`. A denied email domain returns `403 Forbidden` with code `EMAIL_DOMAIN_RULE_DENIED`.

Example response:

```json
{
  "message": "Your account was created.",
  "data": { "userId": "f3e9c2f0-7f6d-4db5-ae3d-31ce9bd83b5a" }
}
```

## Confirm email ownership

`PUT {{baseUrl}}/v1/registration/{{userId}}/email-verification`

Headers: `X-API-Key: {{apiKey}}`, `X-App-Id: {{appSlug}}`, `Content-Type: application/json`.

Use a purpose-scoped credential with `users:verify-email` for the app in `X-App-Id`. Every PUT requires a single-use action token. First configure `email_verification.mode=managed`, issue and verify an `email-verification` challenge, then send its challenge ID and action token to this route. External attestation is supplied during registration; it does not authorize this PUT.

```json
{
  "challengeId": "{{challengeId}}",
  "actionToken": "{{actionToken}}"
}
```

The shared `API_KEY` is not accepted on challenge operations. The response `403 This API credential does not have permission to use this operation.` means the credential lacks the required scope. Bootstrap credentials created or reconciled by S01 include `users:verify-email`; separately issued credentials retain their assigned scopes. An invalid, expired, wrong-app, wrong-user, or replayed action token returns a generic `400` response.
