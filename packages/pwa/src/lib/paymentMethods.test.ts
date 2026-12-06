import { i18n } from "@lingui/core";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import {
  getPaymentHandle,
  getPaymentLink,
  getPaymentMethods,
  getPaymentRequestLink,
  normalizePaymentMethods,
  validatePaymentMethod,
} from "./paymentMethods.ts";
import type { PaymentMethodType } from "#src/models/paymentMethod.ts";

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
});

describe("payment profiles", () => {
  it.each<{ type: PaymentMethodType; value: string; url: string }>([
    { type: "paypal", value: " Alice123 ", url: "https://paypal.me/Alice123" },
    { type: "paypal", value: "paypal.me/Alice123/", url: "https://paypal.me/Alice123" },
    { type: "paypal", value: "https://www.paypal.me/Alice123", url: "https://paypal.me/Alice123" },
    { type: "revolut", value: "@alice123", url: "https://revolut.me/alice123" },
    { type: "revolut", value: "https://revolut.me/alice123", url: "https://revolut.me/alice123" },
    { type: "venmo", value: "@alice-smith", url: "https://venmo.com/u/alice-smith" },
    { type: "venmo", value: "venmo.com/u/alice-smith", url: "https://venmo.com/u/alice-smith" },
    { type: "cash-app", value: "$Alice123", url: "https://cash.app/$Alice123" },
    { type: "cash-app", value: "https://cash.app/$Alice123", url: "https://cash.app/$Alice123" },
  ])("creates a canonical $type link from $value", ({ type, value, url }) => {
    expect(getPaymentLink(type, value)).toBe(url);
    expect(validatePaymentMethod(type, value)).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "http://paypal.me/alice",
    "https://paypal.me.evil.test/alice",
    "https://paypal.me@evil.test/alice",
    "https://evil.test@paypal.me/alice",
    "https://paypal.me:123/alice",
    "https://paypal.me/alice?redirect=evil",
    "https://paypal.me/alice#other",
    "https://paypal.me/alice/10USD",
    "https://paypal.me/%61lice",
    "https://revolut.me/alice",
    "alice@example.com",
    "alice/smith",
    "alice smith",
  ])("rejects unsafe or unsupported PayPal input %s", (input) => {
    expect(getPaymentLink("paypal", input)).toBeNull();
    expect(validatePaymentMethod("paypal", input)).toBeTruthy();
  });

  it.each<PaymentMethodType>(["bizum", "bank-transfer", "other"])(
    "keeps %s instructions as text, even when they contain a URL",
    (type) => expect(getPaymentLink(type, "https://example.com/pay")).toBeNull(),
  );
});

it("preserves legacy Bizum contacts and does not resurrect removed methods", () => {
  expect(getPaymentMethods({ phone: " +34612345678 " })).toEqual({ bizum: "+34612345678" });
  expect(getPaymentMethods({ phone: "" })).toEqual({});
  expect(getPaymentMethods({ phone: "+34612345678", paymentMethods: {} })).toEqual({});
  expect(getPaymentMethods({ phone: "+34612345678", paymentMethods: { venmo: "alice" } })).toEqual({
    venmo: "alice",
  });
});

it("trims receiving details and preserves multi-line instructions", () => {
  expect(
    normalizePaymentMethods({
      bizum: " +34612345678 ",
      paypal: "Alice123",
      "bank-transfer": " Alice Smith\nES00 1234 ",
      other: " Wise: alice@example.com ",
      venmo: " ",
    }),
  ).toEqual({
    bizum: "+34612345678",
    paypal: "https://paypal.me/Alice123",
    "bank-transfer": "Alice Smith\nES00 1234",
    other: "Wise: alice@example.com",
  });
});

it("allows empty drafts to be removed on save and limits instruction length", () => {
  expect(validatePaymentMethod("other", "  ")).toBeNull();
  expect(validatePaymentMethod("other", "x".repeat(1001))).toBeTruthy();
  expect(validatePaymentMethod("bizum", "1".repeat(21))).toBeTruthy();
  expect(validatePaymentMethod("other", "Send using Wise: alice@example.com")).toBeNull();
});

it.each<PaymentMethodType>([
  "bizum",
  "bank-transfer",
  "paypal",
  "revolut",
  "venmo",
  "cash-app",
  "other",
])("allows a blank %s draft to be removed on save", (type) =>
  expect(validatePaymentMethod(type, " ")).toBeNull(),
);

it.each([
  ["bizum", "not a phone", "Bizum phone number"],
  ["bizum", "123", "Bizum phone number"],
  ["paypal", "not a handle", "PayPal.Me"],
  ["revolut", "not a handle", "Revtag"],
  ["venmo", "not a handle", "Venmo"],
  ["cash-app", "not a handle", "$Cashtag"],
] as const)("explains invalid %s receiving details", (type, details, message) => {
  expect(validatePaymentMethod(type, details)).toContain(message);
});

it("accepts formatted and legacy Bizum numbers", () => {
  expect(validatePaymentMethod("bizum", "+34 612 345 678")).toBeNull();
  expect(validatePaymentMethod("bizum", "612345678")).toBeNull();
});

it.each<{ type: PaymentMethodType; value: string; handle: string }>([
  { type: "paypal", value: "https://paypal.me/Alice123", handle: "@Alice123" },
  { type: "paypal", value: "paypal.me/Alice123/", handle: "@Alice123" },
  { type: "revolut", value: "https://revolut.me/alice", handle: "@alice" },
  { type: "venmo", value: "https://venmo.com/u/alice-smith", handle: "@alice-smith" },
  { type: "venmo", value: "@alice-smith", handle: "@alice-smith" },
  { type: "cash-app", value: "https://cash.app/$Alice123", handle: "$Alice123" },
  { type: "cash-app", value: "$Alice123", handle: "$Alice123" },
])("extracts a display and copy handle from $type $value", ({ type, value, handle }) => {
  expect(getPaymentHandle(type, value)).toBe(handle);
});

it("does not extract handles from unsafe links or free-text methods", () => {
  expect(getPaymentHandle("paypal", "https://paypal.me.evil.test/alice")).toBeNull();
  expect(getPaymentHandle("bizum", "612345678")).toBeNull();
  expect(getPaymentHandle("other", "Send using https://venmo.com/u/alice")).toBeNull();
});

describe("payment request links", () => {
  it.each<{ type: PaymentMethodType; value: string; currency: string; url: string }>([
    { type: "paypal", value: "alice", currency: "EUR", url: "https://paypal.me/alice/12.50EUR" },
    { type: "paypal", value: "alice", currency: "JPY", url: "https://paypal.me/alice" },
    { type: "paypal", value: "alice", currency: "ARS", url: "https://paypal.me/alice" },
    { type: "cash-app", value: "$alice", currency: "USD", url: "https://cash.app/$alice/12.50" },
    { type: "cash-app", value: "$alice", currency: "EUR", url: "https://cash.app/$alice" },
    {
      type: "venmo",
      value: "@alice-smith",
      currency: "USD",
      url: "https://account.venmo.com/payment-link?amount=12.50&note=Trip%20to%20Lisbon%20%26%20Porto&txn=pay&recipients=alice-smith",
    },
    {
      type: "venmo",
      value: "@alice-smith",
      currency: "EUR",
      url: "https://account.venmo.com/payment-link?note=Trip%20to%20Lisbon%20%26%20Porto&txn=pay&recipients=alice-smith",
    },
    {
      type: "revolut",
      value: "@alice",
      currency: "EUR",
      url: "https://revolut.me/alice?amount=1250&currency=EUR&note=Trip%20to%20Lisbon%20%26%20Porto",
    },
    {
      type: "revolut",
      value: "@alice",
      currency: "JPY",
      url: "https://revolut.me/alice?note=Trip%20to%20Lisbon%20%26%20Porto",
    },
  ])("prefills what $type supports in $currency", ({ type, value, currency, url }) => {
    expect(
      getPaymentRequestLink(type, value, {
        amount: -1250,
        currency,
        concept: " Trip to Lisbon & Porto ",
      }),
    ).toBe(url);
  });

  it("keeps the recipient for Venmo handles that match Venmo routes", () => {
    expect(
      getPaymentRequestLink("venmo", "@business", {
        amount: 1250,
        currency: "USD",
        concept: "Trip",
      }),
    ).toBe(
      "https://account.venmo.com/payment-link?amount=12.50&note=Trip&txn=pay&recipients=business",
    );
  });

  it("prefills Revolut cent currencies such as HUF but not zero-decimal ones", () => {
    expect(getPaymentRequestLink("revolut", "@alice", { amount: 100000, currency: "HUF" })).toBe(
      "https://revolut.me/alice?amount=100000&currency=HUF",
    );
    expect(getPaymentRequestLink("revolut", "@alice", { amount: 100000, currency: "JPY" })).toBe(
      "https://revolut.me/alice",
    );
  });

  it("only prefills Cash App amounts of at least $1", () => {
    expect(getPaymentRequestLink("cash-app", "$alice", { amount: 99, currency: "USD" })).toBe(
      "https://cash.app/$alice",
    );
    expect(getPaymentRequestLink("cash-app", "$alice", { amount: 100, currency: "USD" })).toBe(
      "https://cash.app/$alice/1.00",
    );
  });

  it("falls back to the profile link when there is nothing to prefill", () => {
    expect(getPaymentRequestLink("venmo", "@alice", { amount: 0, currency: "EUR" })).toBe(
      "https://venmo.com/u/alice",
    );
    expect(getPaymentRequestLink("paypal", "alice", { amount: 0.4, currency: "EUR" })).toBe(
      "https://paypal.me/alice",
    );
  });

  it("never links free-text or invalid methods", () => {
    const request = { amount: 1250, currency: "EUR", concept: "Trip" };
    expect(getPaymentRequestLink("bizum", "612345678", request)).toBeNull();
    expect(getPaymentRequestLink("other", "https://example.com", request)).toBeNull();
    expect(getPaymentRequestLink("paypal", "https://evil.test/alice", request)).toBeNull();
  });
});
