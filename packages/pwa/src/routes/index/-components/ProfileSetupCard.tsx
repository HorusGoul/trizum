import { Trans } from "@lingui/react/macro";
import { Icon } from "@trizum/ui/Icon";
import { CardLink } from "@trizum/ui/CardLink";

export function ProfileSetupCard() {
  return (
    <CardLink href={{ to: "/settings" }}>
      <div className="-mt-0.5 flex h-8 w-8 shrink-0 justify-center">
        <Icon icon="lucide.user-round-pen" className="text-neutral-500 dark:text-neutral-400" />
      </div>
      <div className="flex flex-1 flex-col gap-0.5">
        <span className="text-lg leading-tight font-semibold text-neutral-950 dark:text-neutral-50">
          <Trans>Complete your profile</Trans>
        </span>
        <span className="text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>Add your name so others know who you are and how to pay you</Trans>
        </span>
      </div>
    </CardLink>
  );
}
