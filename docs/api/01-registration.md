# Registration

`POST {{baseUrl}}/v1/registration` creates an identity and an active grant for the app identified by `X-App-Id`. The app credential must include either `users:register` or `users:create`. The shared `API_KEY` fallback is also accepted.

`account.approval` is app-scoped and controls sign-in after registration. `auto_approve` permits login without email proof. `email_verification` allows account creation but blocks login in that app until its grant is verified. A consuming backend verifies ownership and submits confirmation with a credential scoped for `users:verify-email`.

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

`username`, `phone`, and `verifiedEmail` are optional; password length is 8–128 characters. Registration succeeds without email proof and creates an unverified user grant. If the backend has already verified the address and includes `verifiedEmail`, its credential also needs `users:verify-email`; the normalized address must match the submitted email. Otherwise confirm verification after registration using the route below. A proof supplied for one app does not verify the user’s grants in other apps.

App-scoped registration IP and email-domain rules are checked before an account is created. A denied network returns `403 Forbidden` with code `IP_RULE_DENIED`. A denied email domain returns `403 Forbidden` with code `EMAIL_DOMAIN_RULE_DENIED`.

Example response:

```json
{
  "message": "Your account was created.",
  "data": { "userId": "f3e9c2f0-7f6d-4db5-ae3d-31ce9bd83b5a" }
}
```

For apps using `email_verification`, sign-in remains blocked until that app’s grant is confirmed, even though registration succeeded.

If the backend has already verified the address, it may include `verifiedEmail`. Its credential must also include `users:verify-email`, and the normalized address must match the submitted email. Otherwise confirm verification after registration using the route below. A proof supplied for one app does not verify the user’s grants in other apps.

App-scoped registration IP and email-domain rules are checked before an account is created. A denied network or email domain returns `403 Forbidden` with the matching rule code.

## Confirm email ownership

`PUT {{baseUrl}}/v1/registration/{{userId}}/email-verification`

Headers: `X-API-Key: {{apiKey}}`, `X-App-Id: {{appSlug}}`, `Content-Type: application/json`.

The credential must include `users:verify-email`. The backend sends the account email after verifying ownership:

```json
{
  "verifiedEmail": "alex@example.com"
}
```

The normalized email must match the user and the user must have an active grant in this app. Repeating the confirmation is safe and keeps the original verification timestamp. Confirmation in another app does not unlock this app’s grant.
