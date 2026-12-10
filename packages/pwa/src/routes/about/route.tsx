import { parentAt } from "#src/lib/routeParents.ts";
import { Trans } from "@lingui/react/macro";
import { BackButton } from "#src/components/BackButton.js";
import { createFileRoute } from "@trizum/router";
import { AboutLink } from "./-components/AboutLink.js";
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
      <div className="mt-safe container flex h-16 items-center px-2">
        <BackButton />

        <h1 className="max-h-12 truncate px-4 text-xl font-medium">
          <Trans>About</Trans>
        </h1>
      </div>

      <div className="container flex flex-1 flex-col gap-8 px-4 py-6">
        {/* App Info Section */}
        <section className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2">
            <h2 className="text-4xl font-bold text-neutral-950 dark:text-neutral-50">trizum</h2>
            <div className="flex items-center justify-center gap-2 text-sm text-neutral-600 dark:text-neutral-400">
              <p>
                <Trans>Version</Trans> {version}
              </p>
              {commit !== "unknown" && (
                <a
                  href={`https://github.com/HorusGoul/trizum/commit/${commit}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="focus-visible:ring-accent-500 dark:focus-visible:ring-accent-400 rounded-lg bg-neutral-950/5 px-1.5 pt-1 pb-0.5 font-mono leading-none text-neutral-700 outline-hidden hover:bg-neutral-950/10 hover:text-neutral-950 focus-visible:ring-2 dark:bg-white/10 dark:text-neutral-300 dark:hover:bg-white/15 dark:hover:text-neutral-50"
                >
                  {commit}
                </a>
              )}
            </div>
          </div>

          <p className="text-center text-lg text-neutral-600 dark:text-neutral-400">
            <Trans>
              Split expenses for trips, groups, and couples. Add costs together, see who owes what,
              and settle up easily.
            </Trans>
          </p>
        </section>

        {/* Features Section */}
        <section className="flex flex-col gap-4">
          <h3 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Features</Trans>
          </h3>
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

        {/* Links Section */}
        <section className="flex flex-col gap-4">
          <h3 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Links</Trans>
          </h3>
          <div className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
            <AboutLink
              href="https://github.com/HorusGoul/trizum"
              icon="brand.github"
              label={<Trans>View on GitHub</Trans>}
            />
            <AboutLink
              href="https://github.com/HorusGoul/trizum/issues"
              icon="lucide.bug"
              label={<Trans>Report an Issue</Trans>}
            />
            <AboutLink
              href="https://github.com/HorusGoul/trizum/blob/main/LICENSE"
              icon="lucide.scale"
              label={<Trans>License</Trans>}
            />
            <AboutLink
              href={{ to: "/support" }}
              icon="lucide.circle-help"
              label={<Trans>Support</Trans>}
            />
            <SupportIdRow />
            <AboutLink
              href={{ to: "/privacy-policy" }}
              icon="lucide.shield"
              label={<Trans>Privacy Policy</Trans>}
            />
            <AboutLink
              href={{ to: "/terms" }}
              icon="lucide.scroll-text"
              label={<Trans comment="Link to the legal terms page">Terms of Service</Trans>}
            />
          </div>
        </section>

        {/* Contributors Section */}
        <section className="flex flex-col gap-4">
          <h3 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Contributors</Trans>
          </h3>
          <div className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
            <Contributor username="HorusGoul" website="https://horus.dev" />
            <Contributor username="marionauta" />
          </div>
        </section>

        {/* Credits Section */}
        <section className="flex flex-col gap-4">
          <h3 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
            <Trans>Credits</Trans>
          </h3>
          <p className="text-neutral-600 dark:text-neutral-400">
            <Trans>This project uses various open source libraries and tools.</Trans>
          </p>
          <div className="surface flex flex-col divide-y divide-neutral-950/5 overflow-hidden rounded-3xl dark:divide-white/10">
            <AboutLink
              href={{ to: "/about/third-party-licenses" }}
              icon="lucide.book-open"
              label={<Trans>View Third-Party Licenses</Trans>}
            />
          </div>
        </section>

        {/* Footer */}
        <section className="mt-8 pt-6 text-center text-sm text-neutral-600 dark:text-neutral-400">
          <p>
            <Trans>© {currentYear} trizum</Trans>
          </p>
        </section>
      </div>
    </div>
  );
}
