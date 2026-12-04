# Registration

Both registration routes create an identity and grant access to the app identified by `X-App-Id`. The app’s `registration.mode` policy controls the routes. `public` allows self-registration. `any` allows self-registration and backend account creation. `disabled` blocks self-registration while permitting backend account creation and database seeding. New apps default to `disabled`.

`account.approval` is app-scoped. `auto_approve` permits login after account creation, including when `email_verified` is false. `email_verification` blocks login for that app until its app grant is marked verified. A consuming backend verifies ownership and submits confirmation with a credential scoped for `users:verify-email`.

## Public registration

`POST {{baseUrl}}/v1/registration/public`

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
  "message": "Your account was created. You can now sign in to this app.",
  "data": { "userId": "f3e9c2f0-7f6d-4db5-ae3d-31ce9bd83b5a" }
}
```

For apps using `email_verification`, sign-in remains blocked until that app’s grant is confirmed, even though registration succeeded.

## Backend account creation

`POST {{baseUrl}}/v1/registration/internal`

Use the same JSON body as public registration. The app credential must include `users:create`. This endpoint does not use a user session or service-level role. The app must use registration mode `any` or `disabled`. `public` and an unset mode reject this route.

If the app requires email verification, omit `verifiedEmail` to create a pending account and confirm it after the backend completes its ownership check. Inline proof is also accepted when the credential has `users:verify-email` and the normalized address matches. IP and email-domain rules also apply to this route.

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
