import { Trans } from "@lingui/react/macro";
import { useAppSession } from "#src/lib/auth-client.ts";
import { cn } from "@trizum/ui/utils";

export function OfflineAccountNotice() {
  const { isOffline } = useAppSession();

  return (
    <div
      aria-hidden={!isOffline}
      className={cn(
        "grid motion-safe:transition-[grid-template-rows,opacity,translate,margin] motion-safe:duration-200 motion-safe:ease-out-strong",
        isOffline
          ? "grid-rows-[1fr]"
          : "-mb-5 grid-rows-[0fr] opacity-0 motion-safe:-translate-y-2",
      )}
    >
      <div className="overflow-hidden">
        <output className="surface block rounded-2xl px-4 py-3 text-sm text-neutral-600 dark:text-neutral-400">
          <Trans>Working offline. Your account will refresh when you reconnect.</Trans>
        </output>
      </div>
    </div>
  );
}
