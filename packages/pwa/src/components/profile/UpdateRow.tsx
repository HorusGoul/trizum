import { useLingui } from "@lingui/react/macro";
import { use, useState } from "react";
import { toast } from "sonner";
import { dismissSettingsFeedback } from "#src/lib/settingsFeedback.ts";
import { showUpdateResultFeedback } from "#src/lib/updateResultFeedback.ts";
import { UpdateContext, type UpdateCheckResult } from "../UpdateContext.tsx";
import { ProfileRow } from "./ProfileLayout.tsx";

const CHECK_TIMEOUT_MS = 15_000;

export function UpdateRow() {
  const { t } = useLingui();
  const { checkForUpdate, updateAction, update, isUpdating } = use(UpdateContext);
  const [checking, setChecking] = useState(false);

  async function check() {
    dismissSettingsFeedback();
    setChecking(true);
    const id = toast.loading(t`Checking for updates...`, { id: "update-check" });
    let timeout: ReturnType<typeof setTimeout> | undefined;

    try {
      // A store request can hang. Allow another check without interrupting the controller.
      const result = await Promise.race([
        checkForUpdate(),
        new Promise<UpdateCheckResult>((resolve) => {
          timeout = setTimeout(() => resolve("failed"), CHECK_TIMEOUT_MS);
        }),
      ]);

      if (result === "failed") toast.error(t`Failed to check for updates`, { id });
      else if (result === "current") toast.success(t`No updates available`, { id });
      else toast.success(t`Update available`, { id });
    } catch {
      toast.error(t`Failed to check for updates`, { id });
    } finally {
      clearTimeout(timeout);
      setChecking(false);
    }
  }

  if (updateAction === "update-os") {
    return (
      <ProfileRow
        icon="lucide.smartphone"
        title={t`Update iOS first`}
        description={t`The newest version of trizum needs a newer version of iOS.`}
        readOnly
      />
    );
  }

  if (updateAction) {
    return (
      <ProfileRow
        icon="lucide.circle-arrow-down"
        title={updateAction === "download" ? t`Open GitHub releases` : t`Update`}
        description={t`Update available`}
        isDisabled={isUpdating}
        onPress={() => void update().then(showUpdateResultFeedback)}
      />
    );
  }

  return (
    <ProfileRow
      icon="lucide.refresh-cw"
      title={checking ? t`Checking for updates...` : t`Check for updates`}
      isDisabled={checking}
      onPress={() => void check()}
    />
  );
}
