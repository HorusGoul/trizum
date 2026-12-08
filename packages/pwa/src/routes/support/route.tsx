import { parentAt } from "#src/lib/routeParents.ts";
import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import { BackButton } from "#src/components/BackButton.js";
import { Icon } from "@trizum/ui/Icon";
import { createFileRoute } from "@trizum/router";
import { FAQItem } from "./-components/FAQItem.js";
import { SupportLink } from "./-components/SupportLink.js";

export const Route = createFileRoute("/support")({
  parent: parentAt("/"),
  component: Support,
});

function Support() {
  return (
    <div className="flex min-h-full flex-col">
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />

        <h1 className="max-h-12 truncate px-4 text-xl font-medium text-neutral-950 dark:text-neutral-50">
          <Trans>Support</Trans>
        </h1>
      </div>

      <div className="container flex flex-1 flex-col gap-8 px-4 py-6">
        {/* Header Section */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="surface flex h-16 w-16 items-center justify-center rounded-full">
              <Icon
                icon="lucide.circle-help"
                width={32}
                height={32}
                className="text-neutral-700 dark:text-neutral-300"
              />
            </div>
            <p className="text-lg text-neutral-600 dark:text-neutral-400">
              <Trans>Need help with trizum? We&apos;re here to assist you.</Trans>
            </p>
          </div>
        </section>

        {/* Contact Options */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Contact Us</Trans>
          </h2>
          <div className="flex flex-col gap-3">
            <SupportLink
              href="mailto:contact@trizum.app"
              icon="lucide.mail"
              title={t`Email Support`}
              description={t`Send us an email and we'll get back to you as soon as possible.`}
              linkText="contact@trizum.app"
            />
          </div>
        </section>

        {/* Report Issues */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Report Issues</Trans>
          </h2>
          <div className="flex flex-col gap-3">
            <SupportLink
              href="https://github.com/HorusGoul/trizum/issues"
              icon="lucide.bug"
              title={t`Bug Reports`}
              description={t`Found a bug? Let us know on GitHub and we'll fix it.`}
              linkText={t`Open GitHub Issues`}
              isExternal
            />
            <SupportLink
              href="https://github.com/HorusGoul/trizum/issues/new"
              icon="lucide.lightbulb"
              title={t`Feature Requests`}
              description={t`Have an idea to improve trizum? We'd love to hear it.`}
              linkText={t`Submit a Request`}
              isExternal
            />
          </div>
        </section>

        {/* FAQ Section */}
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Frequently Asked Questions</Trans>
          </h2>
          <div className="flex flex-col gap-4">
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
          </div>
        </section>

        {/* Footer */}
        <section className="mt-8 pt-6 text-center text-sm text-neutral-600 dark:text-neutral-400">
          <p>
            <Trans>Thank you for using trizum. Your feedback helps us improve!</Trans>
          </p>
        </section>
      </div>
    </div>
  );
}
