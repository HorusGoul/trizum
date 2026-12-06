import { msg, t } from "@lingui/core/macro";
import {
  paymentMethodTypes,
  type PaymentMethods,
  type PaymentMethodType,
} from "#src/models/paymentMethod.ts";
import { validatePhoneNumber } from "./validation.ts";

export const paymentMethodLabels = {
  bizum: msg`Bizum`,
  "bank-transfer": msg`Bank transfer`,
  paypal: msg`PayPal`,
  revolut: msg`Revolut`,
  venmo: msg`Venmo`,
  "cash-app": msg`Cash App`,
  other: msg`Other`,
};

export const paymentMethodDescriptions = {
  bizum: msg`Your Bizum phone number.`,
  "bank-transfer": msg`Account holder, IBAN or account number, and any other details needed for a transfer.`,
  paypal: msg`Your PayPal.Me username or profile link.`,
  revolut: msg`Your Revtag or Revolut.me profile link. Enable Revtag discoverability in Revolut to receive payments.`,
  venmo: msg`Your Venmo username or profile link.`,
  "cash-app": msg`Your $Cashtag or Cash App profile link.`,
  other: msg`Describe how to pay you, including the service name and your payment details.`,
};

export const paymentMethodPlaceholders = {
  bizum: msg`e.g. 612 345 678`,
  "bank-transfer": msg`e.g. Alex · IBAN or account number`,
  paypal: msg`e.g. paypal.me/yourname`,
  revolut: msg`e.g. @yourname`,
  venmo: msg`e.g. @yourname`,
  "cash-app": msg`e.g. $yourname`,
  other: msg`e.g. Wise · your payment details`,
};

const paymentProfiles = {
  paypal: { host: "paypal.me", prefix: "/", handle: /^[a-z0-9]{1,20}$/i },
  revolut: { host: "revolut.me", prefix: "/", handle: /^[a-z0-9][a-z0-9_.-]*$/i },
  venmo: { host: "venmo.com", prefix: "/u/", handle: /^[a-z0-9_-]+$/i },
  "cash-app": { host: "cash.app", prefix: "/$", handle: /^(?=.*[a-z])[a-z0-9]{1,20}$/i },
};

/** Only construct HTTPS profile links to the selected provider. Never link free text. */
export function getPaymentLink(type: PaymentMethodType, value: string): string | null {
  if (!(type in paymentProfiles)) return null;
  // SAFETY: The membership check narrows the selected method to a supported profile provider.
  const profile = paymentProfiles[type as keyof typeof paymentProfiles];
  let handle = value.trim();

  if (/^(?:www\.)?(?:paypal\.me|revolut\.me|venmo\.com|cash\.app)\//i.test(handle)) {
    handle = `https://${handle}`;
  }

  if (handle.includes(":") || handle.includes("/")) {
    let url: URL;

    try {
      url = new URL(handle);
    } catch {
      return null;
    }

    if (
      url.protocol !== "https:" ||
      (url.hostname !== profile.host && url.hostname !== `www.${profile.host}`) ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    )
      return null;

    if (!url.pathname.startsWith(profile.prefix)) return null;
    handle = url.pathname.slice(profile.prefix.length).replace(/\/$/, "");
  } else {
    handle = handle.replace(/^[@$]/, "");
  }

  if (!profile.handle.test(handle)) return null;

  return `https://${profile.host}${profile.prefix}${handle}`;
}

/** A settlement to prefill in the provider's payment form. */
export interface PaymentRequest {
  /** Minor units (cents) in `currency`; the sign is ignored. */
  amount: number;
  currency: string;
  /** Free-text reason, such as the party name. Only providers with a note field use it. */
  concept?: string;
}

/** PayPal.Me currencies with two decimals; zero-decimal ones (JPY, HUF, TWD) would misread "10.00". */
const payPalCurrencies = new Set([
  "AUD",
  "BRL",
  "CAD",
  "CNY",
  "CZK",
  "DKK",
  "EUR",
  "HKD",
  "ILS",
  "MYR",
  "MXN",
  "NZD",
  "NOK",
  "PHP",
  "PLN",
  "GBP",
  "SGD",
  "SEK",
  "CHF",
  "THB",
  "USD",
]);

/**
 * Currencies whose minor unit is not a cent in the revolut.me web app's currency table. Its form
 * reads `amount` in minor units, so a cent amount would be misread for these.
 */
const revolutNonCentCurrencies = new Set([
  "BHD",
  "CLP",
  "GNF",
  "ISK",
  "JOD",
  "JPY",
  "KRW",
  "KWD",
  "MGA",
  "OMR",
  "PYG",
  "RWF",
  "TND",
  "VND",
  "XAF",
  "XOF",
  "XPF",
]);

/**
 * URLSearchParams writes spaces as "+", which provider apps opening the link show literally.
 * Percent-encoding reads the same in every decoder.
 */
function toQuery(params: URLSearchParams): string {
  return [...params].map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
}

function toDecimalAmount(amount: number): string | null {
  const cents = Math.round(Math.abs(amount));

  return cents > 0 ? (cents / 100).toFixed(2) : null;
}

/**
 * The profile link with the amount and concept prefilled where the provider supports it:
 * PayPal.Me takes an amount and currency, Venmo an amount (USD only) and a note, Cash App an
 * amount (USD only, $1 or more), and Revolut.me an amount in cents, a currency and a note. Revolut does not
 * document its parameters; they are read by the revolut.me web app and it drops the amount when
 * the recipient does not accept the currency.
 */
export function getPaymentRequestLink(
  type: PaymentMethodType,
  value: string,
  request: PaymentRequest,
): string | null {
  const href = getPaymentLink(type, value);

  if (!href) return null;

  const amount = toDecimalAmount(request.amount);
  const currency = request.currency.toUpperCase();
  const concept = request.concept?.trim();

  switch (type) {
    case "paypal":
      return amount && payPalCurrencies.has(currency) ? `${href}/${amount}${currency}` : href;
    case "cash-app":
      // Cash App rejects payments under $1, so smaller balances keep the plain profile link.
      return amount && currency === "USD" && Number(amount) >= 1 ? `${href}/${amount}` : href;
    case "venmo": {
      const prefill = new URLSearchParams();

      if (amount && currency === "USD") prefill.set("amount", amount);

      if (concept) prefill.set("note", concept);

      if (!prefill.toString()) return href;

      // Venmo's payment-link page keeps the recipient for any handle and stays a web page on
      // phones without the app; venmo.com/<handle> collides with Venmo routes and redirects
      // iPhones to the app scheme.
      prefill.set("txn", "pay");
      prefill.set("recipients", new URL(href).pathname.slice("/u/".length));

      return `https://account.venmo.com/payment-link?${toQuery(prefill)}`;
    }

    case "revolut": {
      const prefill = new URLSearchParams();

      if (amount && !revolutNonCentCurrencies.has(currency)) {
        prefill.set("amount", amount.replace(".", ""));
        prefill.set("currency", currency);
      }

      if (concept) prefill.set("note", concept);

      return prefill.toString() ? `${href}?${toQuery(prefill)}` : href;
    }

    default:
      return href;
  }
}

/** Profile handles shown and copied on Pay; full provider URLs remain the navigation target. */
export function getPaymentHandle(type: PaymentMethodType, value: string): string | null {
  const href = getPaymentLink(type, value);

  if (!href) return null;

  const path = new URL(href).pathname;

  return type === "cash-app" ? path.slice(1) : `@${path.slice(path.lastIndexOf("/") + 1)}`;
}

/** Missing methods means a legacy profile; an explicit empty map means all were removed. */
export function getPaymentMethods(source: {
  phone?: string;
  paymentMethods?: PaymentMethods;
}): PaymentMethods {
  return source.paymentMethods ?? (source.phone?.trim() ? { bizum: source.phone.trim() } : {});
}

export function normalizePaymentMethods(methods: PaymentMethods): PaymentMethods {
  const result: PaymentMethods = {};

  for (const type of paymentMethodTypes) {
    const value = methods[type]?.trim();

    if (value) result[type] = getPaymentLink(type, value) ?? value;
  }

  return result;
}

const invalidProfileMessages = {
  paypal: msg`Enter a valid PayPal.Me username or profile link.`,
  revolut: msg`Enter a valid Revtag or Revolut.me profile link.`,
  venmo: msg`Enter a valid Venmo username or profile link.`,
  "cash-app": msg`Enter a valid $Cashtag or Cash App profile link.`,
};

export function validatePaymentMethod(type: PaymentMethodType, value: string): string | null {
  const details = value.trim();

  // Blank drafts are removed by normalizePaymentMethods when settings are saved.
  if (!details) return null;

  if (type === "bizum") {
    if (validatePhoneNumber(details)) {
      return t`The Bizum phone number must be 20 characters or fewer.`;
    }

    const digits = details.replace(/\D/g, "");

    if (!/^\+?[\d\s().-]+$/.test(details) || digits.length < 6 || digits.length > 15) {
      return t`Enter a valid Bizum phone number.`;
    }

    return null;
  }

  if (value.length > 1000) {
    const methodName = t(paymentMethodLabels[type]);

    return t`${methodName} details must be 1000 characters or fewer.`;
  }

  if (type in paymentProfiles && !getPaymentLink(type, details)) {
    // SAFETY: Profile providers and their validation messages share the same keys.
    return t(invalidProfileMessages[type as keyof typeof invalidProfileMessages]);
  }

  return null;
}
