import { Trans } from "@lingui/react/macro";
import { useId } from "react";
import { useAppSession } from "#src/lib/auth-client.ts";
import { Icon } from "@trizum/ui/Icon";
import { ButtonLink } from "@trizum/ui/ButtonLink";

export function EmptyState() {
  const joinHintId = useId();
  const session = useAppSession();
  const isSignedIn = Boolean(session.data?.user);

  return (
    <main className="px-safe-or-4 container flex flex-1 flex-col items-center">
      <div className="flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 [@media(max-height:720px)]:gap-2">
        <Icon
          icon="illustration.shared-expenses"
          className="h-auto w-full max-w-48 text-neutral-500 [--shared-expenses-surface:var(--color-white)] dark:text-neutral-400 dark:[--shared-expenses-surface:var(--color-neutral-900)] [@media(max-height:600px)]:max-w-20! [@media(max-height:720px)]:max-w-32"
          width={620}
          height={560}
        />

        <div className="flex flex-col items-center gap-3 text-center [@media(max-height:720px)]:gap-2">
          <h2 className="text-3xl font-bold tracking-tight [@media(max-height:720px)]:text-2xl">
            <Trans>Split expenses, stay even.</Trans>
          </h2>
          <p className="max-w-sm text-base leading-relaxed text-neutral-600 dark:text-neutral-400 [@media(max-height:720px)]:hidden">
            <Trans>
              Create a party in seconds, track who paid, and settle up without the awkward maths.
            </Trans>
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 [@media(max-height:720px)]:gap-2">
          <ActionLink href={{ to: "/new" }} icon="lucide.list-plus" color="accent">
            <Trans>Create a Party</Trans>
          </ActionLink>
          <div className="flex flex-col gap-1">
            <ActionLink href={{ to: "/join" }} icon="lucide.ampersand" descriptionId={joinHintId}>
              <Trans>Join a party</Trans>
            </ActionLink>
            <p
              id={joinHintId}
              className="text-center text-sm leading-snug text-neutral-600 dark:text-neutral-400"
            >
              <Trans>Use an invite link, QR code, or party code.</Trans>
            </p>
          </div>
        </div>

        <div className="flex flex-col items-center">
          <ButtonLink
            href={{ to: "/migrate/tricount" }}
            size="lg"
            className="w-auto gap-2 px-4 text-sm font-medium"
          >
            <Icon icon="lucide.import" width={18} height={18} />
            <Trans>Import from Tricount</Trans>
          </ButtonLink>
          <ButtonLink
            href={{ to: "/settings/cloud-sync" }}
            routerOptions={{ resetScroll: false }}
            size="lg"
            className="text-accent-700 dark:text-accent-300 w-auto px-4 text-sm font-semibold"
          >
            {isSignedIn ? <Trans>Account</Trans> : <Trans>Sign in</Trans>}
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
  descriptionId,
  children,
}: {
  href: React.ComponentProps<typeof ButtonLink>["href"];
  icon: React.ComponentProps<typeof Icon>["icon"];
  color?: "accent" | "neutral";
  descriptionId?: string;
  children: React.ReactNode;
}) {
  return (
    <ButtonLink
      href={href}
      color={color}
      size="lg"
      aria-describedby={descriptionId}
      className="gap-2 font-semibold"
    >
      <Icon icon={icon} width={20} height={20} />
      {children}
    </ButtonLink>
  );
}
