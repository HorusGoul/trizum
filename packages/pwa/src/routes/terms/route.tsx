import { t } from "@lingui/core/macro";
import { parentAt } from "#src/lib/routeParents.ts";
import { LegalDocument } from "#src/components/LegalDocument.tsx";
import { Trans } from "@lingui/react/macro";
import { createFileRoute } from "@trizum/router";
import { AccountAndUsageTerms } from "./-components/AccountAndUsageTerms.js";
import { LegalTerms } from "./-components/LegalTerms.js";
import { PremiumTerms } from "./-components/PremiumTerms.js";
import { ServiceTerms } from "./-components/ServiceTerms.js";

export const Route = createFileRoute("/terms")({
  parent: parentAt("/about"),
  component: Terms,
});

function Terms() {
  return (
    <LegalDocument
      title={t({ message: "Terms of Service", comment: "Title of the legal terms page" })}
      updated={<Trans>Last updated: July 27, 2026</Trans>}
    >
      <p>
        <Trans>
          These Terms of Service (&quot;Terms&quot;) govern your access to and use of trizum,
          including its website, installed Progressive Web App, Android and iOS applications,
          synchronization services, and related features (collectively, the &quot;Service&quot;).
        </Trans>
      </p>

      <AccountAndUsageTerms />
      <PremiumTerms />
      <ServiceTerms />
      <LegalTerms />
    </LegalDocument>
  );
}
