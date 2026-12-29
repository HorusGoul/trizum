import { parentAt } from "#src/lib/routeParents.ts";
import { t } from "@lingui/core/macro";

import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { ProfileGroup, ProfileRow } from "#src/components/profile/ProfileLayout.tsx";
import { createFileRoute } from "@trizum/router";
import { FAQItem } from "./-components/FAQItem.js";
import { ExternalLinkRow } from "#src/components/ExternalLinkRow.tsx";

export const Route = createFileRoute("/support")({
  parent: parentAt("/"),
  component: Support,
});

function Support() {
  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`Support`} />

      <div className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1">
        <ProfileGroup title={t`Contact Us`}>
          <ExternalLinkRow
            href="mailto:contact@trizum.app"
            icon="lucide.mail"
            label={t`Email Support`}
            description="contact@trizum.app"
          />
        </ProfileGroup>
        <ProfileGroup title={t`Report Issues`}>
          <ExternalLinkRow
            href="https://github.com/HorusGoul/trizum/issues"
            icon="lucide.bug"
            label={t`Bug Reports`}
            description={t`Open GitHub Issues`}
          />
          <ExternalLinkRow
            href="https://github.com/HorusGoul/trizum/issues/new"
            icon="lucide.lightbulb"
            label={t`Feature Requests`}
            description={t`Submit a Request`}
          />
        </ProfileGroup>
        <ProfileGroup title={t`Frequently Asked Questions`}>
          <FAQItem
            question={t`How do I share a group with friends?`}
            answer={t`Open your group's menu, choose Share party, and send the link or show the QR code. Friends open it, pick who they are, and can add and edit expenses with you. Everyone sees the same expenses and balances, and you can keep adding expenses on a trip even when the signal drops.`}
          />
          <FAQItem
            question={t`Is my data secure?`}
            answer={t`Your data is stored locally on your device and synced to trizum servers for collaboration. Data is encrypted during transmission. Groups are shared via links - anyone with the link can access the group. See our Privacy Policy for details.`}
          />
          <FAQItem
            question={t`Can I use trizum without an account?`}
            answer={t`Absolutely! trizum works without requiring any account or sign-up. Just create a group and start tracking expenses.`}
          />
        </ProfileGroup>
        <ProfileGroup>
          <ProfileRow
            href={{ to: "/privacy-policy" }}
            icon="lucide.shield"
            title={t`Privacy Policy`}
          />
        </ProfileGroup>
      </div>
    </div>
  );
}
