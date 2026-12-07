import { Capacitor } from "@capacitor/core";
import { Trans } from "@lingui/react/macro";
import { Button } from "@trizum/ui/Button";
import { Icon } from "@trizum/ui/Icon";
import { use, useEffect, useRef } from "react";
import type { AnalyticsAppContext } from "@trizum/analytics";
import { trackEventWithAppContext } from "#src/lib/analytics.ts";
import { showUpdateResultFeedback } from "#src/lib/updateResultFeedback.ts";
import { UpdateContext } from "./UpdateContext.tsx";

type TrackForcedUpdate = (
  event: "forced_update_shown" | "forced_update_requested",
  context: AnalyticsAppContext,
) => void;

function getAnalyticsAppContext(appVersion: string): AnalyticsAppContext {
  const platform = Capacitor.getPlatform();

  return { appVersion, platform: platform === "android" || platform === "ios" ? platform : "web" };
}

/**
 * Replaces the app with the forced-update screen while this version must
 * update. The app renders normally until a verdict lands, and comes back if a
 * later check clears it. While blocked the app is unmounted, so no screen,
 * sheet, or portal stays reachable behind the takeover.
 */
export function ForcedUpdateGate({
  children,
  track = trackEventWithAppContext,
  appVersion = import.meta.env.VITE_APP_VERSION,
}: {
  children: React.ReactNode;
  track?: TrackForcedUpdate;
  appVersion?: string;
}) {
  const { isUpdateRequired } = use(UpdateContext);
  const didTrackShownRef = useRef(false);

  // Counted once per app session: foreground re-checks and StrictMode replays
  // that keep the screen up are not new takeovers.
  useEffect(() => {
    if (!isUpdateRequired || didTrackShownRef.current) return;

    didTrackShownRef.current = true;
    track("forced_update_shown", getAnalyticsAppContext(appVersion));
  }, [isUpdateRequired, track, appVersion]);

  if (isUpdateRequired) {
    return (
      <ForcedUpdateScreen
        onUpdateRequested={() =>
          track("forced_update_requested", getAnalyticsAppContext(appVersion))
        }
      />
    );
  }

  return children;
}

function ForcedUpdateScreen({ onUpdateRequested }: { onUpdateRequested: () => void }) {
  const { update, isUpdating, updateAction } = use(UpdateContext);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The app content vanished under the user; move focus so assistive
  // technology announces the takeover instead of a removed element.
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  async function requestUpdate() {
    onUpdateRequested();
    showUpdateResultFeedback(await update());
  }

  return (
    <main
      aria-labelledby="forced-update-title"
      className="fixed inset-0 flex flex-col overflow-y-auto bg-neutral-100 dark:bg-black"
    >
      <div className="pt-safe-offset-8 pb-safe-offset-8 container flex flex-1 flex-col items-center justify-center gap-8 px-6">
        <div className="flex max-w-sm flex-col items-center gap-4 text-center">
          <span className="surface flex size-20 items-center justify-center rounded-full text-neutral-950 dark:text-neutral-50">
            <Icon
              icon={
                updateAction === "update-os"
                  ? "lucide.smartphone"
                  : updateAction === "download"
                    ? "lucide.download"
                    : "lucide.circle-arrow-down"
              }
              width={36}
              height={36}
            />
          </span>
          <h1
            id="forced-update-title"
            ref={headingRef}
            tabIndex={-1}
            className="text-3xl font-bold tracking-tight outline-none"
          >
            {updateAction === "update-os" ? (
              <Trans>Update iOS first</Trans>
            ) : (
              <Trans>Update required</Trans>
            )}
          </h1>
          {/* Short paragraphs: one for what happened, one for what to do. */}
          <div className="flex flex-col gap-3 text-base leading-relaxed text-neutral-600 dark:text-neutral-400">
            {updateAction === "update-os" ? (
              <>
                <p>
                  <Trans>The newest version of trizum needs a newer version of iOS.</Trans>
                </p>
                <p>
                  <Trans>
                    Update iOS in Settings → General → Software Update, then update trizum from the
                    App Store.
                  </Trans>
                </p>
              </>
            ) : updateAction === "download" ? (
              <>
                <p>
                  <Trans>This version of trizum is no longer supported.</Trans>
                </p>
                <p>
                  <Trans>
                    Download the newest version from wherever you got trizum, or from GitHub.
                  </Trans>
                </p>
              </>
            ) : (
              <p>
                <Trans>
                  This version of trizum is no longer supported. Update to the latest version to
                  keep using the app.
                </Trans>
              </p>
            )}
          </div>
        </div>

        {/* There is nothing to press until iOS is updated: the App Store can't install it yet. */}
        {updateAction === "update-os" ? null : (
          <Button
            color="accent"
            size="lg"
            className="max-w-sm font-semibold"
            isPending={isUpdating}
            pressAction={requestUpdate}
          >
            {updateAction === "download" ? (
              <Trans>Open GitHub releases</Trans>
            ) : (
              <Trans>Update</Trans>
            )}
          </Button>
        )}
      </div>
    </main>
  );
}
