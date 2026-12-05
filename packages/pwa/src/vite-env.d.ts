/// <reference types="vite-plus/client" />

interface ImportMetaEnv {
  readonly VITE_APP_VERSION: string;
  readonly VITE_APP_COMMIT: string;
  readonly VITE_APP_WSS_URL: string;
  readonly VITE_APP_AUTH_URL?: string;
  readonly VITE_APP_DISABLE_SENTRY?: string;
  readonly VITE_APP_ANALYTICS_URL?: string;
  readonly VITE_APP_DISABLE_ANALYTICS?: string;
  readonly VITE_APP_ENABLE_ANALYTICS?: string;
  readonly VITE_APP_AD_TEST_MODE?: string;
  readonly VITE_APP_ADMOB_ANDROID_APP_OPEN_ID: string;
  readonly VITE_APP_ADMOB_ANDROID_INTERSTITIAL_ID: string;
  readonly VITE_APP_ADMOB_IOS_APP_OPEN_ID: string;
  readonly VITE_APP_ADMOB_IOS_INTERSTITIAL_ID: string;
  readonly VITE_APP_REVENUECAT_TEST_STORE: "false" | "true";
  /** Dev server only: animates the stack of screens in a browser, as the native apps do. */
  readonly VITE_STACK_MOTION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.po" {
  export const messages: Record<string, string>;
}
