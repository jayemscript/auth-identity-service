import Link from "next/link";

import { ApiEndpoint, ApiModulePagination } from "@/components/site/api-docs";
import { Callout, DocsPage, DocSection } from "@/components/site/docs-layout";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

type ChallengePurposeDoc = {
  slug: string;
  title: string;
  description: string;
  methods: string;
  defaultMethod: "otp" | "token";
  issueBody: Record<string, string>;
  issueRecipient: string;
  issueProof: string;
  issueMeaning: string;
  issueErrors?: string[];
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
    description: "Verify the email address for this app's independent account before sign-in.",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { userId: "replace-with-user-id", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The proof and account email are returned to the trusted caller. The user's email is still unverified. A phone-only account has no email address to verify.",
    issueErrors: ["409 · This account has no email address to verify, or its email is already verified."],
    issueAuthorization: "Use the credential for this app.",
    issueRequiresSession: false,
    applyMethod: "PUT",
    applyPath: "/v1/registration/:userId/email-verification",
    applyTitle: "Verify account email",
    applySummary: "Mark this app-owned account's email as verified. The user ID in the URL must match the challenge.",
    applyBody: { challengeId: actionId, actionToken },
    applyAuthorization: "Use the same app credential used to issue and verify the challenge.",
    applyRequiresSession: false,
    applyMessage: "The email address was verified for this app.",
    applyMeaning: "This app's account is verified. Accounts in other apps are unchanged.",
    applyData: {
      userId: "replace-with-user-id",
      appId: "replace-with-app-id",
      verifiedAt: "<ISO 8601 timestamp>",
    },
    applyErrors: [
      "400 · The action token is invalid, expired, or already used.",
      "409 · The account changed before apply.",
    ],
  },
  "password-reset": {
    slug: "password-reset",
    title: "Password reset",
    description: "Let an eligible user prove mailbox access and reset this app's password.",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { email: "user@example.test", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The proof is returned to the trusted caller. The password has not changed. Ineligible addresses still receive 202 with proof and recipientEmail set to null.",
    issueAuthorization: "Use this app's credential. An optional user session must belong to the requested account.",
    issueRequiresSession: false,
    applyMethod: "POST",
    applyPath: "/v1/identity/password-reset",
    applyTitle: "Set a new password",
    applySummary: "Replace the password for this app's account bound to the challenge.",
    applyBody: { challengeId: actionId, actionToken, newPassword: "replace-with-new-password" },
    applyAuthorization: "Use this app's credential. If issue included a user session, include that same session here.",
    applyRequiresSession: false,
    applyMessage: "The password was changed.",
    applyMeaning: "The password changed and sessions for this account were revoked. Accounts in other apps are unaffected.",
    applyData: { userId: "replace-with-user-id", passwordChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid or the account has no credential password.",
      "409 · The account or original session changed.",
    ],
  },
  "email-change": {
    slug: "email-change",
    title: "Email change",
    description: "Confirm control of a new email address before changing this app account's email.",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { newEmail: "new@example.test", method: "otp" },
    issueRecipient: "new@example.test",
    issueProof: "123456",
    issueMeaning: "The proof is returned to the trusted caller for delivery to the new address. The account email is unchanged.",
    issueAuthorization: "Use this app's credential and a recent Bearer access token for the account.",
    issueRequiresSession: true,
    applyMethod: "PATCH",
    applyPath: "/v1/identity/email",
    applyTitle: "Change the email address",
    applySummary: "Apply the exact new email address bound to this app account's challenge.",
    applyBody: { challengeId: actionId, actionToken, newEmail: "new@example.test" },
    applyAuthorization: "Use the same app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The email address was changed.",
    applyMeaning: "The email changed and sessions for this app account were revoked. Other app accounts are unchanged.",
    applyData: { userId: "replace-with-user-id", emailChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this address or session.",
      "409 · The email is already in use or account state changed.",
    ],
  },
  "username-change": {
    slug: "username-change",
    title: "Username change",
    description: "Confirm the current verified mailbox before changing this app account's username.",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { newUsername: "alex.rivera", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "The proof is returned to the trusted caller for delivery to the current verified email. The username is unchanged.",
    issueAuthorization: "Use this app's credential and a recent Bearer access token for the account.",
    issueRequiresSession: true,
    applyMethod: "PATCH",
    applyPath: "/v1/identity/username",
    applyTitle: "Change the username",
    applySummary: "Apply the exact username bound to this app account's challenge.",
    applyBody: { challengeId: actionId, actionToken, newUsername: "alex.rivera" },
    applyAuthorization: "Use the same app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The username was changed.",
    applyMeaning: "The username changed and sessions for this app account were revoked. Other app accounts are unchanged.",
    applyData: { userId: "replace-with-user-id", usernameChangedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this username or session.",
      "409 · The username is already in use or account state changed.",
    ],
  },
  "account-deletion": {
    slug: "account-deletion",
    title: "Account deletion",
    description: "Require fresh mailbox proof and recent sign-in before deleting this app account.",
    methods: "Token only",
    defaultMethod: "token",
    issueBody: { method: "token" },
    issueRecipient: "user@example.test",
    issueProof: "replace-with-token-from-issue",
    issueMeaning: "The proof is returned to the trusted caller for delivery to the current verified email. Nothing is deleted yet.",
    issueAuthorization: "Use this app's credential and a recent Bearer access token for the account.",
    issueRequiresSession: true,
    applyMethod: "POST",
    applyPath: "/v1/identity/account-deletion",
    applyTitle: "Delete the identity",
    applySummary: "Soft-delete this app account and revoke its sessions.",
    applyBody: { challengeId: tokenId, actionToken },
    applyAuthorization: "Use the same app credential and recent user session used at issue.",
    applyRequiresSession: true,
    applyMessage: "The account was deleted.",
    applyMeaning: "This app account was soft-deleted. Accounts and sessions in other apps are unchanged.",
    applyData: { userId: "replace-with-user-id", deletedAt: "<ISO 8601 timestamp>" },
    applyErrors: [
      "400 · The action token is invalid for this account or session.",
      "409 · The account or session changed.",
    ],
  },
  "account-recovery": {
    slug: "account-recovery",
    title: "Account recovery",
    description: "Restore this app's eligible self-deleted account after proving access to its mailbox.",
    methods: "Token only",
    defaultMethod: "token",
    issueBody: { email: "user@example.test", method: "token" },
    issueRecipient: "user@example.test",
    issueProof: "replace-with-token-from-issue",
    issueMeaning: "Eligible requests include a proof. Ineligible requests still return 202 but proof and recipientEmail are null.",
    issueAuthorization: "Use this app's credential. Only an account self-deleted in this app is eligible for recovery.",
    issueRequiresSession: false,
    applyMethod: "POST",
    applyPath: "/v1/identity/account-recovery",
    applyTitle: "Restore this app account",
    applySummary: "Set a new password while restoring this app's self-deleted account.",
    applyBody: {
      challengeId: tokenId,
      actionToken,
      newPassword: "replace-with-new-password",
    },
    applyAuthorization: "Use the same app credential used to issue and verify the challenge.",
    applyRequiresSession: false,
    applyMessage: "This app account was restored.",
    applyMeaning: "This app account was restored. The response includes its original deletion time. Other app accounts are unchanged.",
    applyData: {
      userId: "replace-with-user-id",
      appId: "replace-with-app-id",
      deletedAt: "<ISO 8601 timestamp of original deletion>",
      restoredAt: "<ISO 8601 timestamp>",
    },
    applyErrors: [
      "400 · The action token or password is invalid for this recovery.",
      "409 · This app account is no longer eligible for recovery.",
    ],
  },
  "account-unlock": {
    slug: "account-unlock",
    title: "Account unlock",
    description: "Let the owner clear a temporary sign-in lock by proving access to the account's verified email.",
    methods: "OTP or token",
    defaultMethod: "otp",
    issueBody: { email: "user@example.test", method: "otp" },
    issueRecipient: "user@example.test",
    issueProof: "123456",
    issueMeaning: "OTP is the default. Set method to token to request a link token instead. A currently locked, active, verified account receives a proof. Unknown, unlocked, deleted, disabled, and banned accounts receive 202 with proof and recipientEmail set to null. The app should show the same generic message for every request.",
    issueAuthorization: "Use this app's credential. A user session is not required. Only a verified mailbox for an active temporary lock is eligible.",
    issueRequiresSession: false,
    applyMethod: "POST",
    applyPath: "/v1/identity/account-unlock",
    applyTitle: "Clear the temporary lock",
    applySummary: "Clear only the original active lock bound to the proof. The user must sign in with their password afterward.",
    applyBody: { challengeId: actionId, actionToken },
    applyAuthorization: "Use the same app credential used to issue and verify the challenge. A user session is not required.",
    applyRequiresSession: false,
    applyMessage: "This app account was unlocked. Sign in with your password.",
    applyMeaning: "The original temporary lock was cleared. Login attempt history remains recorded, and the challenge does not create a session.",
    applyData: {
      userId: "replace-with-user-id",
      appId: "replace-with-app-id",
      lockoutId: "replace-with-lockout-id",
      lockedUntil: "<ISO 8601 timestamp>",
      unlockedAt: "<ISO 8601 timestamp>",
    },
    applyErrors: [
      "400 · The action token is invalid, expired, or already used.",
      "409 · The original lock expired, changed, or was already cleared. Retry sign-in or issue a fresh challenge.",
    ],
  },
} satisfies Record<string, ChallengePurposeDoc>;

const sharedErrors = [
  "401 · The app credential or required user session is missing, invalid, or expired.",
  "403 · The credential belongs to another app, or the account state does not allow the operation.",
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
  const issueErrors = "issueErrors" in challenge ? challenge.issueErrors ?? [] : [];
  const challengeId = challenge.defaultMethod === "otp" ? actionId : tokenId;
  const proof = challenge.defaultMethod === "otp" ? "123456" : "replace-with-token-from-issue";
  const issuePath = `/v1/challenges/${challenge.slug}`;
  const verifyPath = `/v1/challenges/${challenge.slug}/replace-with-challenge-id/verify`;
  const verifyAuthorization = slug === "account-recovery" || slug === "account-unlock"
    ? `Use the same app credential used to issue the challenge. ${challenge.title} does not require a signed-in user session or a Bearer access token.`
    : "Use the same app credential used to issue the challenge. Keep the same user session when this purpose requires one.";

  return (
    <DocsPage title={`${challenge.title} challenge`} description={challenge.description}>
      <div className="space-y-5">
        <Callout title="What success means">
          <p>
            <code>Challenge request accepted.</code> means the service prepared a challenge. <code>Challenge proof verified.</code>{" "}
            means the proof matched and an action token was returned. Neither step changes account data; the apply request
            below makes the change. The action token is single-use. The trusted app backend receives the proof and handles delivery.
          </p>
        </Callout>

        {slug === "email-verification" ? (
          <Callout title="Check the result after applying verification">
            <p>After the apply request succeeds, a trusted app backend can read the account's current email state with <Link className="underline underline-offset-4" href="/docs/api/utilities/email-verification-status">GET /v1/utilities/email-verification-status/:userId</Link>. Challenge verification alone does not mark the email as verified.</p>
          </Callout>
        ) : null}

        {slug === "account-unlock" ? (
          <Callout title="Check lock status for a known account">
            <p>Use <Link className="underline underline-offset-4" href="/docs/api/utilities/account-lock-status">GET /v1/utilities/account-lock-status/:userId</Link> to read the current lock for an account your app has identified. Status can change before this challenge is issued, so deliver a proof only when issue returns one. Keep public recovery messages generic.</p>
          </Callout>
        ) : null}

        <DocSection title="This challenge at a glance">
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-3">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Account boundary</dt>
              <dd className="mt-1">This app only</dd>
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
            All three calls use <code>X-App-Id</code> and this app's credential in <code>X-API-Key</code>.
            Omit <code>method</code> to use the default shown above. Replace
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
            message: "Challenge request accepted. Continue with proof verification when a proof is returned.",
            data: {
              challengeId,
              method: challenge.defaultMethod,
              expiresAt: "<ISO 8601 timestamp>",
              proof: challenge.issueProof,
              recipientEmail: challenge.issueRecipient,
            },
          })}
          errors={["400 · The purpose, method, or request body is invalid.", ...issueErrors, ...sharedErrors]}
          curl={makeCurl("POST", issuePath, challenge.issueBody, challenge.issueRequiresSession)}
        />

        <ApiEndpoint
          id={`${slug}-verify`}
          method="POST"
          path={`/v1/challenges/${challenge.slug}/:challengeId/verify`}
          title="2. Verify the proof"
          summary="Send the OTP or token from the issue response. A valid proof can be used once."
          authorization={verifyAuthorization}
          requestExample={formatJson({ proof })}
          responseStatus={200}
          responseMeaning={slug === "account-unlock"
            ? "The proof matched and was consumed. The exact lockedUntil time is now available. Save the actionToken for apply; the account is still locked."
            : "The proof matched and was consumed. Save the actionToken for the apply request; account data is still unchanged."}
          response={formatJson({
            message: "Challenge proof verified. Use the action token to apply the requested change.",
            data: {
              actionToken,
              expiresAt: "<ISO 8601 timestamp>",
              ...(slug === "account-unlock" ? { lockedUntil: "<ISO 8601 timestamp>" } : {}),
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
