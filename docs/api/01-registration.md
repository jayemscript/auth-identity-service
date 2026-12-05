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
