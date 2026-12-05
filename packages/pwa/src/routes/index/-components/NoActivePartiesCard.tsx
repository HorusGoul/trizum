import { Trans } from "@lingui/react/macro";
import { ButtonLink } from "@trizum/ui/ButtonLink";
import { Icon } from "@trizum/ui/Icon";
import { cn } from "@trizum/ui/utils";

export function NoActivePartiesCard() {
  return (
    <section className="flex flex-col items-center justify-center gap-5 px-4 py-12 text-center">
      <div className="surface rounded-full p-4 text-neutral-700 dark:text-neutral-200">
        <Icon icon="lucide.folder-archive" width={22} height={22} />
      </div>

      <div className="max-w-md">
        <h2 className="text-xl font-semibold text-neutral-950 dark:text-neutral-50">
          <Trans>No active parties right now</Trans>
        </h2>
        <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>
            Everything is archived for now. You can reopen any party from the archived screen
            whenever you need it.
          </Trans>
        </p>
      </div>

      <ButtonLink
        href={{ to: "/archived" }}
        color="neutral"
        className="inline-flex w-auto px-4 text-sm font-semibold"
      >
        <Trans>Open archived parties</Trans>
      </ButtonLink>
    </section>
  );
}
