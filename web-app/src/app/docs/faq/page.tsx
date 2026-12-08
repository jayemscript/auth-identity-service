import type { Metadata } from "next";

import { Callout, DocsPage } from "@/components/site/docs-layout";

export const metadata: Metadata = {
  title: "Frequently Asked Questions",
  description: "Answers about supported apps, self-hosting, headless use, and account ownership.",
};

const faqs = [
  {
    question: "What apps and frontend frameworks can use this service?",
    answer: "Any app or framework whose backend can send HTTP requests can use the API. Connect web, mobile, or desktop clients through your backend or BFF so private API credentials stay server-side.",
  },
  {
    question: "Do I have to pay to use it?",
    answer: "The service is free to self-host under the MIT license. You operate the service and database yourself, so your hosting and infrastructure may have their own costs.",
  },
  {
    question: "What does headless mean?",
    answer: "The service provides an API, not sign-in screens, frontend components, or a user interface. Your app builds the experience and calls the API from its backend.",
  },
  {
    question: "Does it manage my app's roles and permissions?",
    answer: "No. It manages identities, sessions, and app access. Each consuming app owns its business roles and permissions and enforces them in its own backend.",
  },
  {
    question: "Can multiple apps use the same service?",
    answer: "Yes. Each app has its own key and independent accounts. The same person can register the same email and username in two apps, but each registration has a separate account, password, verification state, and sessions.",
  },
  {
    question: "Can I try the API without building a BFF first?",
    answer: "Yes. Send requests directly with cURL or Postman. Use a registered app's slug in X-App-Id and its credential in X-API-Key, as shown in the API guides.",
  },
  {
    question: "Does the service send verification email or messages?",
    answer: "No. It does not include an email or messaging service. The challenge API returns an OTP or token to the trusted caller, which can deliver it. You can also use Postman to test the full issue, verify, and apply flow.",
  },
  {
    question: "Is the project production-ready?",
    answer: "The project is in early development. Expect issues and possible security vulnerabilities; review and test it carefully, and report problems through GitHub Issues.",
  },
];

export default function FaqPage() {
  return (
    <DocsPage
      description="Quick answers about using, hosting, and integrating the service."
      title="Frequently Asked Questions"
    >
      <div className="space-y-6">
        <div className="grid gap-3 md:grid-cols-2">
          {faqs.map((faq) => (
            <section
              className="rounded-xl border border-border bg-card p-4 sm:p-5"
              key={faq.question}
            >
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                {faq.question}
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                {faq.answer}
              </p>
            </section>
          ))}
        </div>

        <Callout title="Still need help?">
          <p>
            <a
              className="font-medium text-foreground underline decoration-primary/60 underline-offset-4 hover:text-primary"
              href="https://github.com/jayemscript/auth-identity-service/issues"
              rel="noreferrer"
              target="_blank"
            >
              Submit an issue on GitHub
            </a>{" "}
            with the problem and steps to reproduce it.
          </p>
        </Callout>
      </div>
    </DocsPage>
  );
}
