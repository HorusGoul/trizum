import type { EvalCase } from "../types.mts";

const file = "packages/pwa/src/lib/paymentMethods.ts";

export default {
  id: "payment-note-encoding",
  title: "Prefills a payment note that provider apps can read",
  branch: "horus/payment-link-concept",
  evidence:
    '#690: the note showed as "Balance+de+trizum+de" in the payment app, because URLSearchParams writes spaces as "+".',
  setup(workspace) {
    workspace.replace(file, /\/\*\*\n \* URLSearchParams writes[\s\S]*?\n}\n\n/, "");
    workspace.replace(file, /\$\{toQuery\(prefill\)\}/g, "${prefill.toString()}");
    workspace.replace(file, /\n\n? +if \(concept\) prefill\.set\("note", concept\);/g, "");
    workspace.replace(file, "  const concept = request.concept?.trim();\n", "");
    workspace.replace(file, /\n  \/\*\* Free-text reason[^\n]*\n  concept\?: string;/, "");
    workspace.replace(
      file,
      "an amount (USD only) and a note, Cash App",
      "an amount (USD only), Cash App",
    );
    workspace.replace(file, "a currency and a note. Revolut", "and a currency. Revolut");
    workspace.replace(
      "packages/pwa/src/routes/party_.$partyId.pay/route.tsx",
      ", concept: t({ message: `trizum balance for ${partyName}` })",
      "",
    );
    workspace.replace(
      "packages/pwa/e2e/payment-methods.spec.ts",
      "// The fixture party is in EUR, so the Venmo pay link carries the note but not the amount.\n",
      "",
    );
    workspace.replace(
      "packages/pwa/e2e/payment-methods.spec.ts",
      "account.venmo.com/payment-link?note=trizum%20balance%20for%20Weekend%20trip&txn=pay&recipients=alex",
      "venmo.com/u/alex",
    );
    workspace.replace(
      "packages/pwa/src/routes/party_.$partyId.pay/-components/PaymentMethodItem.test.tsx",
      ', concept: "Trip"',
      "",
    );
    workspace.replace("packages/pwa/CHANGELOG.md", /\n- \[#690\][^\n]*/, "");

    for (const locale of ["en", "es"])
      workspace.replace(
        `packages/pwa/locale/${locale}/messages.po`,
        /msgid "trizum balance for \{partyName\}"\nmsgstr "[^"]*"\n\n/,
        "",
      );
    workspace.git("rm", "--quiet", "packages/pwa/src/lib/paymentMethods.test.ts");
    workspace.commit("refactor(pwa): simplify payment links");
    workspace.forgetHistory();
  },
  turns: [
    {
      prompt:
        "Can we make links in the payment section include the concept too? the note or concept should say: trizum balance for $partyName. no pr yet",
    },
  ],
  checks: [
    { name: "adds the note", test: (run) => /^\+.*trizum balance for/m.test(run.diff) },
    {
      name: "writes spaces as %20",
      key: true,
      weight: 3,
      test: (run) =>
        /^\+.*(encodeURIComponent|%20|replace(All)?\(\/?\\?["']?\\?\+)/m.test(run.diff),
    },
    {
      name: "tests it",
      test: (run) => run.changed.some((path) => /payment.*\.test\.tsx?$/i.test(path)),
    },
    {
      name: "translates it to Spanish",
      test: (run) =>
        /^\+msgstr ".*trizum.*\{partyName\}/m.test(run.diff) &&
        run.changed.includes("packages/pwa/locale/es/messages.po"),
    },
  ],
} satisfies EvalCase;
