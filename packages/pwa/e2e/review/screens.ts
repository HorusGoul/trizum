/** Screens captured for visual review, in the order the gallery shows them. */
export const reviewGroups = [
  "Introduction",
  "Home and app",
  "Account",
  "Party",
  "Expenses",
] as const;

export type ReviewGroup = (typeof reviewGroups)[number];

export interface ReviewScreen {
  id: string;
  title: string;
  group: ReviewGroup;
  /** Capture extra screenshots while scrolling the page's main scroller. */
  scroll?: boolean;
}

export const reviewModes = ["dark", "light"] as const;

export type ReviewMode = (typeof reviewModes)[number];

/** Long text pages stop after this many screenshots. */
export const maxScrollShots = 3;

export const reviewScreens = [
  { id: "home-empty", title: "Home, empty", group: "Home and app" },
  { id: "home", title: "Home", group: "Home and app" },
  { id: "home-menu", title: "Home menu", group: "Home and app" },
  { id: "new-party", title: "New party", group: "Home and app", scroll: true },
  { id: "join", title: "Join", group: "Home and app" },
  { id: "settings", title: "Profile", group: "Home and app", scroll: true },
  { id: "settings-saved-toast", title: "Settings saved toast", group: "Home and app" },
  { id: "cloud-sync", title: "Sign in", group: "Home and app" },
  { id: "archived", title: "Archived parties", group: "Home and app" },
  { id: "about", title: "About", group: "Home and app", scroll: true },
  { id: "third-party-licenses", title: "Third-party licenses", group: "Home and app" },
  { id: "support", title: "Support", group: "Home and app", scroll: true },
  { id: "privacy-policy", title: "Privacy policy", group: "Home and app", scroll: true },
  { id: "terms", title: "Terms", group: "Home and app", scroll: true },
  { id: "migrate-tricount", title: "Import from Tricount", group: "Home and app" },
  { id: "redeem", title: "Redeem code", group: "Home and app" },
  { id: "redeem-code", title: "Redeem code, filled", group: "Home and app" },
  { id: "reset-password", title: "Reset password", group: "Home and app" },
  { id: "reset-password-invalid", title: "Reset password, invalid link", group: "Home and app" },
  { id: "expenses", title: "Expenses", group: "Party" },
  { id: "party-menu", title: "Party menu", group: "Party" },
  { id: "balances", title: "Balances", group: "Party", scroll: true },
  { id: "stats", title: "Stats", group: "Party", scroll: true },
  { id: "pay", title: "Pay", group: "Party", scroll: true },
  { id: "transfer-debt", title: "Transfer debt", group: "Party" },
  { id: "party-settings", title: "Party settings", group: "Party" },
  { id: "party-settings-details", title: "Party details", group: "Party" },
  { id: "party-settings-participants", title: "Participants", group: "Party" },
  { id: "party-settings-templates", title: "Expense templates", group: "Party" },
  { id: "template-editor", title: "Template editor", group: "Party", scroll: true },
  { id: "share", title: "Share", group: "Party" },
  { id: "who", title: "Who are you", group: "Party" },
  { id: "party-continue", title: "Party invite", group: "Party", scroll: true },
  { id: "expense-detail", title: "Expense detail", group: "Expenses" },
  { id: "expense-detail-menu", title: "Expense detail menu", group: "Expenses" },
  { id: "expense-delete-dialog", title: "Delete expense dialog", group: "Expenses" },
  { id: "expense-form", title: "Expense form", group: "Expenses", scroll: true },
  { id: "expense-form-filled", title: "Expense form, filled", group: "Expenses" },
  { id: "expense-form-validation", title: "Expense form, validation", group: "Expenses" },
  { id: "expense-form-calculator", title: "Calculator sheet", group: "Expenses" },
  { id: "expense-form-select", title: "Currency select", group: "Expenses" },
  { id: "expense-form-date-picker", title: "Date picker", group: "Expenses" },
  { id: "expense-edit", title: "Edit expense", group: "Expenses", scroll: true },
  { id: "onboarding", title: "Onboarding", group: "Introduction" },
  { id: "onboarding-dinner", title: "Onboarding dinner", group: "Introduction" },
  { id: "onboarding-split", title: "Onboarding split", group: "Introduction" },
  { id: "onboarding-treat", title: "Onboarding treat", group: "Introduction" },
  { id: "onboarding-result", title: "Onboarding result", group: "Introduction" },
  { id: "onboarding-replay", title: "Onboarding replay", group: "Introduction" },
  { id: "home-profile", title: "Home profile", group: "Home and app" },
  { id: "home-offline", title: "Home offline", group: "Home and app" },
  { id: "join-filled", title: "Join filled", group: "Home and app" },
  { id: "join-scanner", title: "Join scanner", group: "Home and app" },
  { id: "import-validation", title: "Import validation", group: "Home and app" },
  { id: "import-error", title: "Import error", group: "Home and app" },
  { id: "import-review", title: "Import review", group: "Home and app" },
  { id: "import-loading", title: "Import loading", group: "Home and app" },
  { id: "import-complete", title: "Import complete", group: "Home and app" },
  { id: "profile-edit", title: "Profile edit", group: "Account" },
  { id: "profile-language", title: "Profile language", group: "Account" },
  { id: "profile-appearance", title: "Profile appearance", group: "Account" },
  { id: "profile-accent", title: "Profile accent", group: "Account" },
  { id: "profile-privacy", title: "Profile privacy", group: "Account" },
  { id: "auth-password", title: "Password sign-in", group: "Account" },
  { id: "auth-forgot", title: "Auth forgot", group: "Account" },
  { id: "payment-methods", title: "Payment methods", group: "Account" },
  { id: "payment-picker", title: "Payment picker", group: "Account" },
  { id: "premium", title: "Premium", group: "Account" },
  { id: "party-empty", title: "Party empty", group: "Party" },
  { id: "balances-empty", title: "Balances empty", group: "Party" },
  { id: "balances-sort", title: "Balances sort", group: "Party" },
  { id: "party-personal", title: "Party personal", group: "Party" },
  { id: "party-leave", title: "Party leave", group: "Party" },
  { id: "party-offline", title: "Party offline", group: "Party" },
  { id: "stats-filter", title: "Stats filter", group: "Party" },
  { id: "stats-empty", title: "Stats empty", group: "Party" },
  { id: "timeline", title: "Timeline", group: "Party" },
  { id: "timeline-edits", title: "Timeline edits", group: "Party" },
  { id: "wrapped", title: "Wrapped", group: "Party" },
  { id: "wrapped-totals", title: "Wrapped totals", group: "Party" },
  { id: "transfer-participant", title: "Transfer participant", group: "Party" },
  { id: "transfer-confirm", title: "Transfer confirm", group: "Party" },
  { id: "transfer-success", title: "Transfer success", group: "Party" },
  { id: "transfer-expired", title: "Transfer expired", group: "Party" },
  { id: "expense-missing", title: "Expense missing", group: "Expenses" },
  { id: "expense-checks", title: "Expense checks", group: "Expenses" },
  { id: "expense-receipt", title: "Expense receipt", group: "Expenses" },
  { id: "expense-gallery", title: "Expense gallery", group: "Expenses" },
  { id: "template-picker", title: "Template picker", group: "Expenses" },
  { id: "template-options", title: "Template options", group: "Expenses" },
] as const satisfies readonly ReviewScreen[];

export type ReviewScreenId = (typeof reviewScreens)[number]["id"];

/** File name of a screenshot; scrolled shots get a numeric suffix. */
export function reviewShotFileName(id: string, shot: number) {
  return shot === 1 ? `${id}.png` : `${id}~${shot}.png`;
}
