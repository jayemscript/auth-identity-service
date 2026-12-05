import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage, DocSection } from "@/components/site/docs-layout";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type ChallengePurposeDoc = {
  slug: string;
  title: string;
  description: string;
  scope: string;
  methods: string;
  defaultMethod: "otp" | "token";
  issueBody: Record<string, string>;
  issueRecipient: string;
  issueProof: string;
  issueMeaning: string;
  issueAuthorization: string;
  issueRequiresSession: boolean;
  applyMethod: HttpMethod;
  applyPath: string;
  applyTitle: string;
  applySummary: string;
  applyBody: Record<string, string>;
  applyAuthorization: string;
  applyRequiresSession: boolean;
  applyMessage: string;
  applyMeaning: string;
  applyData: Record<string, string | boolean>;
  applyErrors: string[];
};

const actionId = "otp-replace-with-id";
const tokenId = "token-replace-with-id";
const actionToken = "replace-with-action-token";

export const CHALLENGE_PURPOSE_DOCS = {
  "email-verification": {
    slug: "email-verification",
    title: "Email verification",
    description: "Verify an email address for one app without changing verification status in other apps.",
    scope: "users:verify-email",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { userId: "replace-with-user-id", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The challenge is ready. The user's email is not verified yet.",
    issueAuthorization: "Use an app credential with users:verify-email. Managed email verification must be enabled for this app.",
    issueRequiresSession: false,
    applyMethod: "PUT",
    applyPath: "/v1/registration/:userId/email-verification",
    applyTitle: "Verify the app grant",
    applySummary: "Mark only this app's grant as verified. The user ID in the URL must match the challenge.",
    applyBody: { challengeId: actionId, actionToken },
    applyAuthorization: "Use the same app credential with users:verify-email used to issue and verify the challenge.",
    applyRequiresSession: false,
    applyMessage: "The email address was verified for this app.",
    applyMeaning: "This app's grant is now verified. Other apps' grants are unchanged.",
    applyData: {
      userId: "replace-with-user-id",
      appId: "replace-with-app-id",
      verifiedAt: "<ISO 8601 timestamp>",
    },
    applyErrors: [
      "400 · The action token is invalid, expired, or already used.",
      "409 · The account or app grant changed before apply.",
    ],
  },
  "password-reset": {
    slug: "password-reset",
    title: "Password reset",
    description: "Let an eligible user prove mailbox access and set a new credential password.",
    scope: "users:reset-password",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { email: "user@example.test", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The challenge is ready. The password has not changed. Ineligible addresses still receive 202 with proof and recipientEmail set to null.",
    issueAuthorization: "Use the designated identity app credential with users:reset-password. An optional user session must belong to the requested user.",
    issueRequiresSession: false,
    applyMethod: "POST",
    applyPath: "/v1/identity/password-reset",
    applyTitle: "Set a new password",
    applySummary: "Replace the credential password for the account bound to the challenge.",
    applyBody: { challengeId: actionId, actionToken, newPassword: "replace-with-new-password" },
    applyAuthorization: "Use the designated identity app credential. If issue included a user session, include that same session here.",
    applyRequiresSession: false,
    applyMessage: "The password was changed.",
    applyMeaning: "The password changed and active sessions across apps were revoked. The user must sign in again.",
    applyData: { userId: "replace-with-user-id", passwordChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid or the account has no credential password.",
      "409 · The account, grant, or original session changed.",
    ],
  },
  "email-change": {
    slug: "email-change",
    title: "Email change",
    description: "Confirm control of a new email address before changing the identity email.",
    scope: "users:change-email",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { newEmail: "new@example.test", method: "otp" },
    issueRecipient: "new@example.test",
    issueProof: "123456",
    issueMeaning: "The challenge is ready and the proof is sent to the new address. The account email is unchanged.",
    issueAuthorization: "Use the designated identity app credential and a recent Bearer access token for that same app.",
    issueRequiresSession: true,
    applyMethod: "PATCH",
    applyPath: "/v1/identity/email",
    applyTitle: "Change the email address",
    applySummary: "Apply the exact new email address that was bound to the challenge.",
    applyBody: { challengeId: actionId, actionToken, newEmail: "new@example.test" },
    applyAuthorization: "Use the same identity app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The email address was changed.",
    applyMeaning: "The email changed and active sessions were revoked. The user must sign in again.",
    applyData: { userId: "replace-with-user-id", emailChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this address or session.",
      "409 · The email is already in use or account state changed.",
    ],
  },
  "username-change": {
    slug: "username-change",
    title: "Username change",
    description: "Confirm the current verified mailbox before changing the account username.",
    scope: "users:change-username",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { newUsername: "alex.rivera", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The challenge is ready and the proof is sent to the current verified email. The username is unchanged.",
    issueAuthorization: "Use the designated identity app credential and a recent Bearer access token for that same app.",
    issueRequiresSession: true,
    applyMethod: "PATCH",
    applyPath: "/v1/identity/username",
    applyTitle: "Change the username",
    applySummary: "Apply the exact username that was bound to the challenge.",
    applyBody: { challengeId: actionId, actionToken, newUsername: "alex.rivera" },
    applyAuthorization: "Use the same identity app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The username was changed.",
    applyMeaning: "The username changed and active sessions were revoked. The user must sign in again.",
    applyData: { userId: "replace-with-user-id", usernameChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this username or session.",
      "409 · The username is already in use or account state changed.",
    ],
  },
  "account-deletion": {
    slug: "account-deletion",
    title: "Account deletion",
    description: "Require a fresh mailbox proof and recent sign-in before deleting an identity.",
    scope: "users:delete-account",
    methods: "Token only",
    defaultMethod: "token",
    issueBody: { method: "token" },
    issueRecipient: "user@example.test",
    issueProof: "replace-with-token-from-issue",
    issueMeaning: "The challenge is ready and the proof is sent to the current verified email. Nothing is deleted yet.",
    issueAuthorization: "Use the designated identity app credential and a recent Bearer access token for that same app.",
    issueRequiresSession: true,
    applyMethod: "POST",
    applyPath: "/v1/identity/account-deletion",
    applyTitle: "Delete the identity",
    applySummary: "Soft-delete the user-requested identity and revoke its active app grants and sessions.",
    applyBody: { challengeId: tokenId, actionToken },
    applyAuthorization: "Use the same identity app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The account was deleted.",
    applyMeaning: "The identity was soft-deleted. Active grants and sessions across apps were revoked.",
    applyData: { userId: "replace-with-user-id", deletedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this account or session.",
      "409 · The account, grant, or session changed.",
    ],
  },
  "account-recovery": {
    slug: "account-recovery",
    title: "Account recovery",
    description: "Restore only an eligible identity or prior grant after proving access to its original mailbox.",
    scope: "users:restore-account",
    methods: "Token only",
    defaultMethod: "token",
    issueBody: { email: "user@example.test", method: "token" },
    issueRecipient: "user@example.test",
    issueProof: "replace-with-token-from-issue",
    issueMeaning: "Eligible requests include a proof. Ineligible requests still return 202 but proof and recipientEmail are null.",
    issueAuthorization: "Use the app credential with users:restore-account. The app can recover only its own eligible prior grant. Restoring a self-deleted identity also requires account.allow_reregistration=true.",
    issueRequiresSession: false,
    applyMethod: "POST",
    applyPath: "/v1/identity/account-recovery",
    applyTitle: "Restore the account or app grant",
    applySummary: "Send newPassword for initial identity restoration, or currentPassword to restore a later app grant only.",
    applyBody: {
      challengeId: tokenId,
      actionToken,
      email: "user@example.test",
      newPassword: "replace-with-new-password",
    },
    applyAuthorization: "Use the same requesting app credential used to issue and verify the challenge.",
    applyRequiresSession: false,
    applyMessage: "The account access was restored.",
    applyMeaning: "identityRestored=true means the identity and this app's prior grant were restored. Otherwise only this app's eligible prior grant was restored.",
    applyData: {
      userId: "replace-with-user-id",
      appId: "replace-with-app-id",
      restoredAt: "<ISO 8601 timestamp>",
      identityRestored: true,
    },
    applyErrors: [
      "400 · The action token, email, or password is invalid for this recovery.",
      "409 · The identity or requesting app grant is not eligible.",
    ],
  },
} satisfies Record<string, ChallengePurposeDoc>;

const sharedErrors = [
  "401 · The app credential or required user session is missing, invalid, or expired.",
  "403 · The credential lacks its purpose scope or an app policy blocks the operation.",
  "429 · Too many challenges were requested. Wait for Retry-After before trying again.",
  "503 · PostgreSQL or in-memory challenge storage is unavailable.",
];

function makeCurl(method: HttpMethod, path: string, body: object, includeSession: boolean) {
  const lines = [
    `curl --request ${method} 'http://localhost:7000${path}'`,
    "  --header 'X-App-Id: your-app-slug'",
    "  --header 'X-API-Key: replace-with-credential-id.your-secret'",
  ];
  if (includeSession)
    lines.push("  --header 'Authorization: Bearer replace-with-access-token'");
  lines.push("  --header 'Content-Type: application/json'");
  lines.push(`  --data-raw '${JSON.stringify(body)}'`);
  return lines.join(" \\\n");
}

function formatJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function ChallengePurposeDoc({
  slug,
  previous,
  next,
}: {
  slug: keyof typeof CHALLENGE_PURPOSE_DOCS;
  previous?: { title: string; href: string };
  next?: { title: string; href: string };
}) {
  const challenge = CHALLENGE_PURPOSE_DOCS[slug];
  const challengeId = challenge.defaultMethod === "otp" ? actionId : tokenId;
  const proof = challenge.defaultMethod === "otp" ? "123456" : "replace-with-token-from-issue";
  const issuePath = `/v1/challenges/${challenge.slug}`;
  const verifyPath = `/v1/challenges/${challenge.slug}/replace-with-challenge-id/verify`;

  return (
    <DocsPage title={`${challenge.title} challenge`} description={challenge.description}>
      <div className="space-y-5">
        <Callout title="What success means">
          <p>
            <code>Challenge issuance accepted.</code> means the service prepared the challenge. <code>Challenge proof verified.</code>{" "}
            means the proof matched and an action token was returned. Neither step changes account data; the apply request
            below makes the change. The action token is single-use. The trusted app backend receives the proof and handles delivery.
          </p>
        </Callout>

        <DocSection title="This challenge at a glance">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Required scope</dt>
              <dd className="mt-1"><code>{challenge.scope}</code></dd>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Proof methods</dt>
              <dd className="mt-1">{challenge.methods} · default {challenge.defaultMethod}</dd>
            </div>
            <div className="rounded-xl border border-border bg-card p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Apply endpoint</dt>
              <dd className="mt-1"><code>{challenge.applyMethod} {challenge.applyPath}</code></dd>
            </div>
          </dl>
          <p className="text-sm leading-6 text-muted-foreground">
            All three calls use <code>X-App-Id</code> and the same purpose-scoped app credential in <code>X-API-Key</code>.
            The shared service key is not accepted. Omit <code>method</code> to use the default shown above. Replace
            sample values in the cURL commands before running them.
          </p>
        </DocSection>

        <ApiEndpoint
          id={`${slug}-issue`}
          method="POST"
          path={issuePath}
          title="1. Issue the challenge"
          summary="Request the proof for this purpose. The service selects the recipient from the account or the requested change."
          authorization={challenge.issueAuthorization}
          requestExample={formatJson(challenge.issueBody)}
          responseStatus={202}
          responseMeaning={challenge.issueMeaning}
          response={formatJson({
            message: "Challenge issuance accepted.",
            data: {
              challengeId,
              method: challenge.defaultMethod,
              expiresAt: "<ISO 8601 timestamp>",
              proof: challenge.issueProof,
              recipientEmail: challenge.issueRecipient,
            },
          })}
          errors={["400 · The purpose, method, or request body is invalid.", ...sharedErrors]}
          curl={makeCurl("POST", issuePath, challenge.issueBody, challenge.issueRequiresSession)}
        />

        <ApiEndpoint
          id={`${slug}-verify`}
          method="POST"
          path={`/v1/challenges/${challenge.slug}/:challengeId/verify`}
          title="2. Verify the proof"
          summary="Send the OTP or token from the issue response. A valid proof can be used once."
          authorization="Use the same scoped app credential used to issue the challenge. Keep the same user session when this purpose requires one."
          requestExample={formatJson({ proof })}
          responseStatus={200}
          responseMeaning="The proof matched and was consumed. Save the actionToken for the apply request; account data is still unchanged."
          response={formatJson({
            message: "Challenge proof verified.",
            data: {
              actionToken,
              expiresAt: "<ISO 8601 timestamp>",
            },
          })}
          errors={["400 · The proof is invalid, expired, exhausted, or already used.", ...sharedErrors]}
          curl={makeCurl("POST", verifyPath, { proof }, challenge.issueRequiresSession)}
        />

        <ApiEndpoint
          id={`${slug}-apply`}
          method={challenge.applyMethod}
          path={challenge.applyPath}
          title={`3. ${challenge.applyTitle}`}
          summary={challenge.applySummary}
          authorization={challenge.applyAuthorization}
          requestExample={formatJson(challenge.applyBody)}
          responseStatus={200}
          responseMeaning={challenge.applyMeaning}
          response={formatJson({ message: challenge.applyMessage, data: challenge.applyData })}
          errors={[...challenge.applyErrors, ...sharedErrors]}
          curl={makeCurl(
            challenge.applyMethod,
            challenge.applyPath.replace(":userId", "replace-with-user-id"),
            challenge.applyBody,
            challenge.applyRequiresSession,
          )}
        />

        <ApiModulePagination previous={previous} next={next} />
      </div>
    </DocsPage>
  );
}
