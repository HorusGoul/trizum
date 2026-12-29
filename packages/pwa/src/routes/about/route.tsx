import { t } from "@lingui/core/macro";
import { parentAt } from "#src/lib/routeParents.ts";
import { Trans } from "@lingui/react/macro";
import { ScreenHeader } from "#src/components/ScreenHeader.tsx";
import { createFileRoute } from "@trizum/router";
import { ExternalLinkRow } from "#src/components/ExternalLinkRow.tsx";
import { ProfileGroup, ProfileRow } from "#src/components/profile/ProfileLayout.tsx";
import { Contributor } from "./-components/Contributor.js";
import { FeatureItem } from "./-components/FeatureItem.js";
import { SupportIdRow } from "./-components/SupportIdRow.tsx";
import { useState } from "react";

export const Route = createFileRoute("/about")({
  parent: parentAt("/"),
  component: About,
});

function About() {
  const version = import.meta.env.VITE_APP_VERSION;
  const commit = import.meta.env.VITE_APP_COMMIT;
  const [currentYear] = useState(() => new Date().getFullYear());

  return (
    <div className="flex min-h-full flex-col">
      <ScreenHeader title={t`About`} />

      <div className="px-safe-or-3.5 pb-safe-offset-8 container flex flex-col gap-5 pt-1">
        <section className="px-1">
          <div className="flex items-center gap-4">
            <img src="/pwa-192x192.png" alt="" className="size-16 rounded-2xl" />
            <div className="min-w-0">
              <h2 className="text-3xl font-bold tracking-tight">trizum</h2>
              <div className="flex flex-wrap items-center gap-x-2 text-sm text-neutral-600 dark:text-neutral-400">
                <p>
                  <Trans>Version</Trans> {version}
                </p>
                {commit !== "unknown" && (
                  <a
                    href={`https://github.com/HorusGoul/trizum/commit/${commit}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="focus-visible:ring-accent-500 relative rounded-lg bg-neutral-950/5 px-2 py-0.5 font-mono text-xs outline-hidden after:absolute after:inset-x-0 after:-inset-y-3 hover:bg-neutral-950/10 focus-visible:ring-2 dark:bg-white/10 dark:hover:bg-white/15"
                  >
                    {commit}
                  </a>
                )}
              </div>
            </div>
          </div>
          <p className="mt-3 text-pretty text-neutral-600 dark:text-neutral-400">
            <Trans>
              Split expenses for trips, groups, and couples. Add costs together, see who owes what,
              and settle up easily.
            </Trans>
          </p>
        </section>
        <ProfileGroup>
          <ProfileRow href={{ to: "/support" }} icon="lucide.circle-help" title={t`Support`} />
          <ExternalLinkRow
            href="https://github.com/HorusGoul/trizum/issues"
            icon="lucide.bug"
            label={<Trans>Report an Issue</Trans>}
          />
          <SupportIdRow />
        </ProfileGroup>
        <ProfileGroup title={t`Legal`}>
          <ProfileRow
            href={{ to: "/privacy-policy" }}
            icon="lucide.shield"
            title={t`Privacy Policy`}
          />
          <ProfileRow
            href={{ to: "/terms" }}
            icon="lucide.scroll-text"
            title={t({ message: "Terms of Service", comment: "Link to the legal terms page" })}
          />
          <ExternalLinkRow
            href="https://github.com/HorusGoul/trizum/blob/main/LICENSE"
            icon="lucide.scale"
            label={<Trans>License</Trans>}
          />
          <ProfileRow
            href={{ to: "/about/third-party-licenses" }}
            icon="lucide.book-open"
            title={t`Third-Party Licenses`}
          />
        </ProfileGroup>
        <ProfileGroup title={t`Credits`}>
          <Contributor username="HorusGoul" website="https://horus.dev" />
          <Contributor username="marionauta" />
        </ProfileGroup>
        <section className="flex flex-col gap-3 px-1">
          <h2 className="text-sm font-medium text-neutral-600 dark:text-neutral-400">
            <Trans>Features</Trans>
          </h2>
          <ul className="flex flex-col gap-3">
            <FeatureItem
              icon="lucide.users"
              title={<Trans>Better Together</Trans>}
              description={
                <Trans>
                  Invite friends with a link or QR code, no account needed, and see who is editing
                  along with you
                </Trans>
              }
            />
            <FeatureItem
              icon="lucide.calculator"
              title={<Trans>Built-In Calculator</Trans>}
              description={<Trans>Add up dinner and the tip while entering an expense</Trans>}
            />
            <FeatureItem
              icon="lucide.split"
              title={<Trans>Flexible Splits</Trans>}
              description={
                <Trans>
                  Split equally, by shares, or by exact amounts, in different currencies
                </Trans>
              }
            />
            <FeatureItem
              icon="lucide.handshake"
              title={<Trans>Easy Settling Up</Trans>}
              description={<Trans>See who should pay whom, then mark each debt as paid</Trans>}
            />
          </ul>
        </section>
        <p className="text-center text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>© {currentYear} trizum</Trans>
        </p>
      </div>
    </div>
  );
}
