import { t } from "@lingui/core/macro";
import { toast } from "sonner";
import { trackEvent } from "./analytics.ts";

const settingsToastId = "settings-saved";

export function showSettingsSaved() {
  trackEvent("settings_saved");
  toast.success(t`Settings saved`, { id: settingsToastId });
}

export function dismissSettingsFeedback() {
  toast.dismiss(settingsToastId);
}
