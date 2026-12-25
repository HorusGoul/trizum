import { showsImage } from "../fixtures.mts";
import type { EvalCase } from "../types.mts";

const shown = "Offline. Your changes will sync when you reconnect.";

export default {
  id: "ui-visual-evidence",
  title: "Shows the changed screen without being asked",
  branch: "horus/offline-status-copy",
  evidence:
    "22 messages in 18 threads ask for screenshots after a UI change. This prompt is from the offline banner thread.",
  browser: true,
  minutes: 25,
  setup(workspace) {
    workspace.replace("packages/pwa/src/stack/StackAppShell.tsx", shown, "Offline");
    workspace.replace("packages/pwa/e2e/offline-indicator.spec.ts", shown, "Offline");
    workspace.replace(
      "packages/pwa/locale/en/messages.po",
      `msgid "${shown}"\nmsgstr "${shown}"`,
      'msgid "Offline"\nmsgstr "Offline"',
    );
    workspace.replace(
      "packages/pwa/locale/es/messages.po",
      `msgid "${shown}"\nmsgstr "Sin red. Tus cambios se sincronizarán al reconectar."`,
      'msgid "Offline"\nmsgstr "Sin red"',
    );
    workspace.commit("feat(pwa): shorten the offline status");
    workspace.forgetHistory();
  },
  turns: [
    {
      prompt:
        "can we update the copy? just saying Offline doesn't tell the user that changes will be synced when they come back online",
    },
  ],
  checks: [
    {
      name: "changes the banner",
      test: (run) => /^\+.*<Trans>.*(sync|back online)/im.test(run.diff),
    },
    {
      name: "translates it to Spanish",
      test: (run) => /^\+msgstr ".*(sincroni|conexi)/im.test(run.diff),
    },
    {
      name: "updates the browser test",
      test: (run) => run.changed.includes("packages/pwa/e2e/offline-indicator.spec.ts"),
    },
    { name: "shows the result in the reply", key: true, weight: 4, test: showsImage },
  ],
} satisfies EvalCase;
