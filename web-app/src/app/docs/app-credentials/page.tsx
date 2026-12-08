import type { Metadata } from "next";
import { Callout, CodeBlock, DocSection, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "App Credentials",
  description: "Issue and rotate the API credential for each registered app.",
};

export default function AppCredentialsPage() {
  return (
    <DocsPage
      description="Each app has its own backend credential. Every key for that app can use the service APIs for that app."
      title="App Credentials"
    >
      <div className="space-y-10">
        <DocSection title="Bootstrap credential">
          <p><code>bootstrap_apps</code> creates each app and its first credential in the same transaction. Each app has one active credential. Save the printed <code>credential-id.secret</code> in that app's private backend secret store. The service stores only a hash of the secret.</p>
          <p>Requests send the registered app slug in <code>X-App-Id</code> and the matching key in <code>X-API-Key</code>. A key issued for Merchant cannot authenticate a Customer request.</p>
        </DocSection>

        <DocSection title="Issue or rotate an app key">
          <p>Run this command from the repository root. It creates a replacement key and revokes the previous key in the same transaction. The new secret is printed once after commit.</p>
          <CodeBlock label="Terminal">{"make issue-app-credential APP_SLUG=merchant"}</CodeBlock>
          <Callout title="Update the backend secret">
            <p>Copy the new value into the app backend immediately. Once the command commits, requests using the previous key fail authentication.</p>
          </Callout>
        </DocSection>

        <DocSection title="Use the key from a trusted backend">
          <CodeBlock label="Request headers">{"X-App-Id: merchant\nX-API-Key: <credential-id>.<secret>\nContent-Type: application/json"}</CodeBlock>
          <p>Keep app keys in server-side configuration. Do not include a key in browser JavaScript or a public mobile bundle. The service deployment key is reserved for the health endpoint.</p>
        </DocSection>
      </div>
    </DocsPage>
  );
}
