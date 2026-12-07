import { Trans } from "@lingui/react/macro";
import { useAppSession } from "#src/lib/auth-client.ts";
import { Icon } from "@trizum/ui/Icon";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { CardLink } from "@trizum/ui/CardLink";

export function EmptyState() {
  const session = useAppSession();
  const isSignedIn = Boolean(session.data?.user);

  return (
    <main className="pb-safe-offset-8 container flex flex-1 flex-col items-center px-4 [@media(max-height:600px)]:pb-0! [@media(max-height:720px)]:pb-2">
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center gap-6 [@media(max-height:600px)]:gap-2! [@media(max-height:720px)]:gap-3">
        <Icon
          icon="illustration.shared-expenses"
          className="h-auto w-full max-w-72 text-neutral-500 [--shared-expenses-surface:var(--color-white)] dark:text-neutral-400 dark:[--shared-expenses-surface:var(--color-neutral-900)] [@media(max-height:600px)]:max-w-40! [@media(max-height:720px)]:max-w-48"
          width={620}
          height={560}
        />

        <div className="flex flex-col items-center gap-3 text-center [@media(max-height:720px)]:gap-2">
          <h2 className="text-3xl font-bold tracking-tight [@media(max-height:720px)]:text-2xl">
            <Trans>Split expenses, stay even.</Trans>
          </h2>
          <p className="max-w-sm text-base leading-relaxed text-neutral-600 dark:text-neutral-400 [@media(max-height:600px)]:hidden [@media(max-height:720px)]:text-sm [@media(max-height:720px)]:leading-snug">
            <Trans>
              Create a party in seconds, track who paid, and settle up without the awkward maths.
            </Trans>
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 [@media(max-height:720px)]:gap-2">
          <ActionLink href={{ to: "/new" }} icon="lucide.list-plus" color="accent">
            <Trans>Create a Party</Trans>
          </ActionLink>
          <ActionLink href={{ to: "/join" }} icon="lucide.ampersand">
            <Trans>Join with a code</Trans>
          </ActionLink>
        </div>

        <CardLink
          href={{ to: "/settings/cloud-sync" }}
          routerOptions={{ resetScroll: false }}
          className="items-center gap-3 [@media(max-height:600px)]:p-2! [@media(max-height:720px)]:gap-2 [@media(max-height:720px)]:p-3"
        >
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 [@media(max-height:720px)]:size-10">
            <Icon
              icon={isSignedIn ? "lucide.cloud-check" : "lucide.cloud"}
              width={22}
              height={22}
            />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="font-semibold">
              <Trans>Keep every party in sync</Trans>
            </span>
            <span className="text-sm leading-snug text-neutral-600 dark:text-neutral-400 [@media(max-height:600px)]:hidden">
              {isSignedIn ? (
                <Trans>Manage your cloud account and synced data.</Trans>
              ) : (
                <Trans>Securely access your data on all your devices.</Trans>
              )}
            </span>
          </span>
          <span className="shrink-0 rounded-full bg-neutral-950/5 px-3 py-1.5 text-sm font-semibold text-neutral-950 dark:bg-white/10 dark:text-neutral-50">
            {isSignedIn ? <Trans>Manage</Trans> : <Trans>Sign in</Trans>}
          </span>
        </CardLink>

        <div className="flex flex-wrap justify-center gap-1">
          <ButtonLink
            href={{ to: "/migrate/tricount" }}
            size="sm"
            className="w-auto gap-2 px-4 font-medium text-neutral-600 dark:text-neutral-400"
          >
            <Icon icon="lucide.import" width={18} height={18} />
            <Trans>Import from Tricount</Trans>
          </ButtonLink>
          {/* Compact screens reach the tour from the app menu, so the actions still fit. */}
          <ButtonLink
            href={{ to: "/onboarding" }}
            size="sm"
            className="w-auto gap-2 px-4 font-medium text-neutral-600 dark:text-neutral-400 [@media(max-height:720px)]:hidden"
          >
            <Icon icon="lucide.sparkles" width={18} height={18} />
            <Trans>Take a quick tour</Trans>
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}

function ActionLink({
  href,
  icon,
  color = "neutral",
  children,
}: {
  href: React.ComponentProps<typeof ButtonLink>["href"];
  icon: React.ComponentProps<typeof Icon>["icon"];
  color?: "accent" | "neutral";
  children: React.ReactNode;
}) {
  return (
    <ButtonLink href={href} color={color} size="lg" className="gap-2 font-semibold">
      <Icon icon={icon} width={20} height={20} />
      {children}
    </ButtonLink>
  );
}
