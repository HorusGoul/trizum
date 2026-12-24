import { SplashScreen } from "@capacitor/splash-screen";
import { I18nProvider } from "@lingui/react";
import { createRoot } from "react-dom/client";
import { initializeI18n } from "../lib/i18n.ts";
import { AppRecoveryDialog } from "./AppRecoveryDialog.tsx";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import "../index.css";

export function showStorageRecovery() {
  createRoot(document.getElementById("root")!).render(
    <I18nProvider i18n={initializeI18n()}>
      <PwaUIProvider>
        <AppRecoveryDialog initiallyOpen />
      </PwaUIProvider>
    </I18nProvider>,
  );
  void SplashScreen.hide();
}
