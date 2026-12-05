import type { Metadata } from "next";

import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Authentication and Guards",
  description: "Use the registered app key and that app's user session.",
};

export default function AuthenticationPage() {
  return (
    <DocsPage
      description="Each request names an app and proves that its trusted backend holds a credential for that app. User session routes add a signed access token."
      title="Authentication and Guards"
    >
      <div className="space-y-10">
        <DocSection title="Two headers identify and authenticate the app">
          <p><code>X-App-Id</code> is the registered app slug, such as <code>merchant</code>. <code>X-API-Key</code> must be the current key issued to that app, formatted as <code>&lt;credential-id&gt;.&lt;secret&gt;</code>.</p>
          <p>Each app has a separate credential. A request with a key issued to another app is rejected. The service deployment key is reserved for <code>GET /health</code>.</p>
          <CodeBlock label="Request headers">{"X-App-Id: public-ecommerce-web\nX-API-Key: <credential-id>.<secret>\nContent-Type: application/json"}</CodeBlock>
        </DocSection>

        <DocSection title="Protected user routes also check the session">
          <p>Routes that act for a signed-in user also need <code>Authorization: Bearer &lt;access-token&gt;</code>. The access token, session, and user must belong to the app in <code>X-App-Id</code>. Every account must have a verified email before the service issues a session.</p>
          <CodeBlock label="Protected request">{"GET /v1/sessions\nX-App-Id: public-ecommerce-web\nX-API-Key: <credential-id>.<secret>\nAuthorization: Bearer <access-token>"}</CodeBlock>
          <p>One current key authorizes that app's API calls. Keep it in the app's trusted backend and rotate it if it is exposed.</p>
        </DocSection>

        <DocSection title="Keep the credential in your BFF">
          <p>A browser app should call its own backend-for-frontend. Store the app credential in the BFF environment and forward it only from server-side requests.</p>
          <CodeBlock label="BFF .env">{"AUTH_SERVICE_URL=http://localhost:7000\nAUTH_SERVICE_APP_SLUG=merchant\nAUTH_SERVICE_APP_CREDENTIAL=<credential-id>.<secret>"}</CodeBlock>
          <CodeBlock label="Server-side BFF request">{"const serviceUrl = process.env.AUTH_SERVICE_URL;\nconst appSlug = process.env.AUTH_SERVICE_APP_SLUG;\nconst apiKey =\n  process.env.AUTH_SERVICE_APP_CREDENTIAL ||\n  process.env.AUTH_SERVICE_API_KEY;\n\nif (!apiKey) throw new Error(\"Configure an identity service API key.\");\n\nconst response = await fetch(`${serviceUrl}/v1/auth/login`, {\n  method: \"POST\",\n  headers: {\n    \"Content-Type\": \"application/json\",\n    \"X-App-Id\": appSlug,\n    \"X-API-Key\": apiKey,\n  },\n  body: JSON.stringify({ userName, password }),\n});"}</CodeBlock>
          <Callout title="Server-only configuration">
            <p>Do not use a `NEXT_PUBLIC_` prefix for these variables. That prefix exposes the value to browser code.</p>
          </Callout>
        </DocSection>

        <DocSection title="Health check">
          <p>The deployment key is used for the service health endpoint. It cannot authenticate app API calls.</p>
          <CodeBlock label="Health check">{"GET /health\nX-API-Key: <value of API_KEY>"}</CodeBlock>
        </DocSection>
      </div>
    </DocsPage>
  );
}
