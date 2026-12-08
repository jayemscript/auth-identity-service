# Registration

Registration creates a new account owned by the app selected by X-App-Id. The same email and username may be used in other apps; those registrations create separate user IDs, password credentials, verification state, and sessions.

Every registration uses the app's active credential. Credentials have no operation scopes. The shared API_KEY is reserved for health checks and is rejected on /v1.

## Create an account

POST {{baseUrl}}/v1/registration

Headers: X-API-Key: {{apiKey}}, X-App-Id: {{appSlug}}, Content-Type: application/json.

~~~json
{
  "name": "Alex Rivera",
  "email": "alex@example.com",
  "username": "alex.rivera",
  "password": "ChangeMe123!",
  "phone": "+15551234567"
}
~~~

username and phone are optional. Password length is 8–128 characters. A successful response returns the new app-local userId. The new account starts with an unverified email and cannot create a session until the email-verification challenge is applied.

Each app's IP and email-domain security rules are checked before account creation. A denied network returns 403 with code IP_RULE_DENIED. A denied email domain returns 403 with code EMAIL_DOMAIN_RULE_DENIED.

~~~json
{
  "message": "Your account was created.",
  "data": { "userId": "<app-local-user-id>" }
}
~~~

## Verify the account email

Use the app-local user ID returned by registration:

1. POST /v1/challenges/email-verification with { "userId": "<app-local-user-id>", "method": "otp" }.
2. Copy the proof from the 202 issue response. No email sender or callback is part of this API.
3. POST /v1/challenges/email-verification/{challengeId}/verify with { "proof": "<proof>" }.
4. PUT {{baseUrl}}/v1/registration/{{userId}}/email-verification with the returned challengeId and actionToken.

~~~json
{
  "challengeId": "<challenge-id>",
  "actionToken": "<action-token>"
}
~~~

The issue call returns the proof to the authenticated caller. The verify call returns an action token but does not change the account. The PUT marks only this app-owned user's email as verified. A valid app credential must be used for all calls; there is no external verifiedEmail attestation path.

An invalid, expired, wrong-app, wrong-user, or replayed action token returns a generic 400 response. The user must request a new challenge if verification was uncertain or the action token expired.

## Register with a phone number

Phone registration creates the account only after the user proves control of the phone. The identity service does not send SMS: the trusted app backend delivers the returned code through its own SMS provider. Phone signup can omit email. If the app collects an email separately, it does not become the phone account's sign-in identifier automatically.

### 1. Request an SMS code

`POST {{baseUrl}}/v1/registration/phone/issue` with the app's active credential:

~~~json
{ "phoneNumber": "+6591234567" }
~~~

The phone must use E.164 format. The service returns HTTP `202` with `challengeId`, `expiresAt`, `proof`, and `recipientPhone`. Keep the response on the trusted app backend: it passes the challenge ID to the client and delivers the six-digit `proof` through its SMS provider. Codes expire after five minutes, allow five attempts, and a resend replaces the previous code for that app and phone. Issuance is limited to five per app and phone and 30 per app and source IP per minute. Throttled responses include `Retry-After`.

~~~bash
curl --request POST '{{baseUrl}}/v1/registration/phone/issue' \
  --header 'X-App-Id: {{appSlug}}' \
  --header 'X-API-Key: {{apiKey}}' \
  --header 'Content-Type: application/json' \
  --data '{"phoneNumber":"+6591234567"}'
~~~

### 2. Verify the code and create the account

`POST {{baseUrl}}/v1/registration/phone/complete` with the same app credential. In Postman, copy `data.challengeId` to `challengeId` and `data.proof` to `code`:

~~~json
{
  "challengeId": "{{challengeId}}",
  "code": "{{proof}}",
  "name": "Alex Rivera",
  "password": "ChangeMe123!",
  "username": "alex.rivera"
}
~~~

`username` is optional. The service atomically consumes the code and creates the app-local account, password credential, audit record, and `user.created` event. A successful HTTP `201` response returns the new `userId`. Invalid or already-used codes return `400`. A valid code for a phone or username that is already in use in this app returns `409`; the same phone number can be registered in another app.

~~~bash
curl --request POST '{{baseUrl}}/v1/registration/phone/complete' \
  --header 'X-App-Id: {{appSlug}}' \
  --header 'X-API-Key: {{apiKey}}' \
  --header 'Content-Type: application/json' \
  --data '{"challengeId":"{{challengeId}}","code":"{{proof}}","name":"Alex Rivera","password":"ChangeMe123!","username":"alex.rivera"}'
~~~

Use the phone number and password at `POST /v1/auth/login`. The email-based device-verification flow is for email-login accounts. Enrolled MFA still applies to phone accounts. SMS MFA uses its own phone field and does not change the login phone. Phone changes, password reset, account unlock, deletion, and recovery for phone-only accounts are not part of this release.
