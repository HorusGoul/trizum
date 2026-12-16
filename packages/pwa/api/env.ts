import type { AutomergeDocuments } from "./automergeDocuments";
import type { ReceiptImages } from "./premium/receiptImage";
import type { ReceiptAnalysisAI } from "./premium/receiptSuggestions";
import type { I18n } from "@lingui/core";
import type { SupportedLocale } from "../src/lib/locales.js";

export interface ApiEnv {
  SENTRY_DSN?: string;
  SENTRY_ENABLED?: string;
  SENTRY_ENVIRONMENT?: string;
  ASSETS: Fetcher;
  DB: D1Database;
  EMAIL: SendEmail;
  /** Cloudflare Flagship; unset until the binding is configured, so every flag uses its default. */
  FLAGS?: Flagship;
  SPYCAT?: Pick<Fetcher, "fetch">;
  MCP_ANALYTICS_ENABLED?: string;
  MCP_WRITE_LIMITER?: RateLimit;
  AI?: ReceiptAnalysisAI;
  IMAGES?: ReceiptImages;
  RECEIPT_RATE_LIMITER?: RateLimit;
  APPLE_APP_BUNDLE_IDENTIFIER?: string;
  APPLE_CLIENT_SECRET?: string;
  APPLE_KEY_ID?: string;
  APPLE_PRIVATE_KEY?: string;
  APPLE_SERVICE_ID?: string;
  APPLE_TEAM_ID?: string;
  AUTOMERGE_WSS_URL?: string;
  AUTH_EMAIL_FROM?: string;
  AUTH_REQUIRE_EMAIL_VERIFICATION?: string;
  BETTER_AUTH_ALLOWED_HOSTS?: string;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_TRUSTED_ORIGINS?: string;
  BETTER_AUTH_URL?: string;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  /** Clients at this `x.y.z` version or older must update; empty or malformed is off. */
  FORCE_UPDATE_UP_TO_VERSION?: string;
  GOOGLE_ANDROID_APK_CLIENT_ID?: string;
  GOOGLE_ANDROID_CLIENT_ID?: string;
  GOOGLE_ANDROID_GOOGLE_PLAY_CLIENT_ID?: string;
  GOOGLE_CLIENT_IDS?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_IOS_CLIENT_ID?: string;
  GOOGLE_WEB_CLIENT_ID?: string;
  PARTY_MEMBERSHIP_TIMEOUT_MS?: string;
  PARTY_BOOST_SANDBOX_USER_ID?: string;
  PARTY_SHARE_PREVIEW_TIMEOUT_MS?: string;
  REVENUECAT_PROJECT_ID?: string;
  REVENUECAT_SECRET_API_KEY?: string;
}

export interface ApiHonoEnv {
  Bindings: ApiEnv;
  Variables: {
    documents: AutomergeDocuments;
    i18n: I18n;
    locale: SupportedLocale;
    session: unknown;
    user: {
      email: string;
      emailVerified: boolean;
      id: string;
      image?: string | null;
      name: string;
    };
  };
}
