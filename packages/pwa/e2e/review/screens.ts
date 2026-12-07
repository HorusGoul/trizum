/** Screens captured for visual review, in the order the gallery shows them. */
export const reviewGroups = ["Home and app", "Party", "Expenses"] as const;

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
  { id: "onboarding-story", title: "Onboarding, story", group: "Home and app" },
  { id: "onboarding-wizard", title: "Onboarding, wizard", group: "Home and app" },
  { id: "onboarding-sandbox", title: "Onboarding, sandbox", group: "Home and app" },
  { id: "home-empty", title: "Home, empty", group: "Home and app" },
  { id: "home", title: "Home", group: "Home and app" },
  { id: "home-menu", title: "Home menu", group: "Home and app" },
  { id: "new-party", title: "New party", group: "Home and app", scroll: true },
  { id: "join", title: "Join", group: "Home and app" },
  { id: "settings", title: "Settings", group: "Home and app", scroll: true },
  { id: "settings-saved-toast", title: "Settings saved toast", group: "Home and app" },
  { id: "cloud-sync", title: "Cloud sign-in", group: "Home and app" },
  { id: "archived", title: "Archived parties", group: "Home and app" },
  { id: "about", title: "About", group: "Home and app", scroll: true },
  { id: "third-party-licenses", title: "Third-party licenses", group: "Home and app" },
  { id: "support", title: "Support", group: "Home and app", scroll: true },
  { id: "privacy-policy", title: "Privacy policy", group: "Home and app", scroll: true },
  { id: "terms", title: "Terms", group: "Home and app", scroll: true },
  { id: "migrate-tricount", title: "Migrate from Tricount", group: "Home and app" },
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
] as const satisfies readonly ReviewScreen[];

export type ReviewScreenId = (typeof reviewScreens)[number]["id"];

/** File name of a screenshot; scrolled shots get a numeric suffix. */
export function reviewShotFileName(id: string, shot: number) {
  return shot === 1 ? `${id}.png` : `${id}~${shot}.png`;
}
