import type { Metadata } from "next";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Authentication and Guards",
  description: "Understand the app headers, API credential scopes, and user session guard.",
};

export default function AuthenticationPage() {
  return (
    <DocsPage
      description="Each request names an app and proves that its trusted backend holds a credential for that app. User session routes add a signed access token."
      title="Authentication and Guards"
    >
      <div className="space-y-10">
        <DocSection title="Two headers identify and authenticate the app">
          <p><code>X-App-Id</code> is the registered app slug, such as <code>public-ecommerce-web</code>. For <code>X-API-Key</code>, use the recommended app credential shown once at issuance, formatted as <code>&lt;credential-id&gt;.&lt;secret&gt;</code>. If a consuming backend does not have one, the service’s `API_KEY` from its `.env` also works.</p>
          <p>An app credential must be active, unexpired, issued to the app named by `X-App-Id`, and carry the route’s required scope. The shared service `API_KEY` works with any active app slug and bypasses per-credential scopes, so keep it on trusted servers and prefer a separate scoped credential for each app.</p>
          <CodeBlock label="Request headers">{"X-App-Id: public-ecommerce-web\nX-API-Key: <credential-id>.<secret>\nContent-Type: application/json"}</CodeBlock>
        </DocSection>

        <DocSection title="Protected user routes also check the session">
          <p>Routes that act for a signed-in user also need <code>Authorization: Bearer &lt;access-token&gt;</code>. The user session guard checks the signed token, active database session, app audience, user status, active app grant, and app email-verification policy before continuing.</p>
          <CodeBlock label="Protected request">{"GET /v1/sessions\nX-App-Id: public-ecommerce-web\nX-API-Key: <credential-id>.<secret>\nAuthorization: Bearer <access-token>"}</CodeBlock>
          <p>API credentials are further limited by their scopes. For example, login requires `auth:login`, token verification requires `tokens:verify`, refresh requires `tokens:refresh`, and session self-service requires the relevant `sessions:read:self` or `sessions:revoke:self` scope.</p>
        </DocSection>

        <DocSection title="Keep the credential in your BFF">
          <p>A browser app should call its own backend-for-frontend. Store the app credential in the BFF environment. If you need the shared-key fallback, store the service’s `API_KEY` as `AUTH_SERVICE_API_KEY` instead. When both are set, the request should use the app credential.</p>
          <CodeBlock label="BFF .env">{"AUTH_SERVICE_URL=http://localhost:7000\nAUTH_SERVICE_APP_SLUG=public-ecommerce-web\nAUTH_SERVICE_APP_CREDENTIAL=<credential-id>.<secret>\n# Optional fallback from the identity service .env\nAUTH_SERVICE_API_KEY=<service API_KEY>"}</CodeBlock>
          <CodeBlock label="Server-side BFF request">{"const serviceUrl = process.env.AUTH_SERVICE_URL;\nconst appSlug = process.env.AUTH_SERVICE_APP_SLUG;\nconst apiKey =\n  process.env.AUTH_SERVICE_APP_CREDENTIAL ||\n  process.env.AUTH_SERVICE_API_KEY;\n\nif (!apiKey) throw new Error(\"Configure an identity service API key.\");\n\nconst response = await fetch(`${serviceUrl}/v1/auth/login`, {\n  method: \"POST\",\n  headers: {\n    \"Content-Type\": \"application/json\",\n    \"X-App-Id\": appSlug,\n    \"X-API-Key\": apiKey,\n  },\n  body: JSON.stringify({ userName, password }),\n});"}</CodeBlock>
          <Callout title="Server-only configuration">
            <p>Do not use a `NEXT_PUBLIC_` prefix for these variables. That prefix exposes the value to browser code.</p>
          </Callout>
        </DocSection>

        <DocSection title="The service API key also works as a fallback">
          <p>The service’s shared `API_KEY` works for `GET /health` and as a fallback `X-API-Key` on `/v1` routes. For `/v1`, include an active app slug in `X-App-Id`. This key is shared across apps and is not restricted by app credential scopes; use app-specific credentials for routine consuming-app traffic.</p>
          <CodeBlock label="Health check">{"GET /health\nX-API-Key: <value of API_KEY>"}</CodeBlock>
          <CodeBlock label="Fallback for an app request">{"POST /v1/auth/login\nX-App-Id: public-ecommerce-web\nX-API-Key: <value of API_KEY>"}</CodeBlock>
        </DocSection>
      </div>
    </DocsPage>
  );
}
