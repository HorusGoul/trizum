import { Buffer } from "node:buffer";
import { MAX_RECEIPT_REQUEST_BYTES } from "../../src/lib/api/receiptContract";
import { createReceiptImageTestHarness } from "../premium/receiptImageTestHarness";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { createPartyBoostTestHarness } from "../premium/partyBoostTestHarness";
import type { ReceiptAnalysisAI } from "../premium/receiptSuggestions";

const image = "data:image/jpeg;base64,/9j/AA==";

const receipt = {
  merchantName: "Corner shop",
  titleSuggestions: [],
  total: "12.34",
  currency: "EUR",
  currencyEvidence: "EUR",
  currencyEvidenceSource: null,
  items: [{ name: "Apples", quantity: "0,750 kg", unitPrice: "2.490", lineTotal: "1.87" }],
};

describe("receipt analysis authorization and contract", () => {
  let harness: Awaited<ReturnType<typeof createPartyBoostTestHarness>>;
  const run = vi.fn<ReceiptAnalysisAI["run"]>();
  const limit = vi.fn<RateLimit["limit"]>();
  let images: ReturnType<typeof createReceiptImageTestHarness>;
  beforeAll(async () => {
    harness = await createPartyBoostTestHarness();
  }, 30_000);
  afterAll(async () => {
    await harness?.dispose();
  });
  beforeEach(async () => {
    await harness.resetPartyState();
    run.mockReset().mockResolvedValue(completion(JSON.stringify(receipt)));
    limit.mockReset().mockResolvedValue({ success: true });
    images = createReceiptImageTestHarness();
    harness.env.IMAGES = images.images;
    harness.env.AI = { run };
    harness.env.RECEIPT_RATE_LIMITER = { limit };
  });

  function gemmaInput() {
    const input = run.mock.calls[0][1];

    if (!("messages" in input)) throw new Error("Expected Gemma input");

    return input;
  }

  async function boostedParty() {
    const partyId = harness.createParty();
    const owner = await harness.createUser();
    owner.join(partyId);
    harness.customers.set(owner.id, "subscription");
    expect((await harness.request("PUT", partyId, owner.cookie)).status).toBe(200);

    return { partyId, owner };
  }

  test("requires sign-in before invoking AI", async () => {
    expect((await harness.requestReceipt(harness.createParty(), image)).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
    expect(images.info).not.toHaveBeenCalled();
  });
  test("requires party membership and a server-verified Boost", async () => {
    const user = await harness.createUser();
    const partyId = harness.createParty();
    expect((await harness.requestReceipt(partyId, image, user.cookie)).status).toBe(403);
    user.join(partyId);
    // A client-edited shared cache cannot authorize an expensive server call.
    harness.documents.get(partyId)!.boost = {
      forged: {
        boostId: "forged",
        participantId: user.participantId,
        boostedAt: new Date().toISOString(),
        checkedAt: new Date().toISOString(),
      },
    };
    const response = await harness.requestReceipt(partyId, image, user.cookie);
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: { code: "boost_required" } });
    expect(run).not.toHaveBeenCalled();
  });
  test("lets a non-Premium member use another member's active Boost", async () => {
    const { partyId } = await boostedParty();
    const member = await harness.createUser();
    member.join(partyId);
    const response = await harness.requestReceipt(partyId, image, member.cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Server-Timing")).toMatch(
      /^session;dur=[\d.]+, access;dur=[\d.]+, party;dur=[\d.]+, image;dur=[\d.]+, extraction;dur=[\d.]+$/,
    );
    await expect(response.json()).resolves.toEqual(receipt);
    expect(run).toHaveBeenCalledOnce();
  });

  const compact = {
    merchant: "Mercado",
    title: "Fruta",
    amount: "1.240,50",
    currency: "EUR",
    evidence: "€",
  };

  test("uses one private Gemma call for editor suggestions", async () => {
    const { partyId, owner } = await boostedParty();
    run.mockResolvedValueOnce(completion(JSON.stringify(compact)));

    const response = await harness.requestReceipt(partyId, image, owner.cookie, "en", {
      includeItems: false,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Server-Timing")).toContain("extraction;dur=");
    expect(response.headers.get("Server-Timing")).not.toContain("verification");
    await expect(response.json()).resolves.toEqual({
      merchantName: "Mercado",
      titleSuggestions: ["Fruta"],
      total: "1240.50",
      currency: "EUR",
      currencyEvidence: "€",
      currencyEvidenceSource: "printed",
      items: [],
    });
    expect(run).toHaveBeenCalledOnce();
    expect(run).toHaveBeenCalledWith(
      "@cf/google/gemma-4-26b-a4b-it",
      expect.objectContaining({
        messages: [
          { role: "system", content: expect.stringContaining("Never calculate") },
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: images.preparedImage, detail: "high" } },
            ],
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: expect.objectContaining({
            name: "compact",
            strict: true,
            schema: expect.objectContaining({
              additionalProperties: false,
              required: ["amount", "currency", "evidence", "merchant", "title"],
            }),
          }),
        },
        chat_template_kwargs: { enable_thinking: false },
        store: false,
        stream: false,
        temperature: 0,
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  test("requires a Boost before preparing an editor suggestion", async () => {
    const member = await harness.createUser();
    const partyId = harness.createParty();
    member.join(partyId);

    const response = await harness.requestReceipt(partyId, image, member.cookie, "en", {
      includeItems: false,
    });

    expect(response.status).toBe(403);
    expect(images.info).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
  });

  test.each([
    completion(JSON.stringify({ ...compact, items: receipt.items })),
    completion(JSON.stringify({ ...compact, amount: 12.34 })),
    completion("private invalid JSON"),
    completion(JSON.stringify(compact), "length"),
    {
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify(compact), refusal: "private refusal" },
        },
      ],
    },
    new Error("private provider failure"),
  ])("sanitizes failed editor suggestions without another model call", async (result) => {
    const { partyId, owner } = await boostedParty();

    if (result instanceof Error) run.mockRejectedValueOnce(result);
    else run.mockResolvedValueOnce(result);

    const response = await harness.requestReceipt(partyId, image, owner.cookie, "en", {
      includeItems: false,
    });

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: { code: "unavailable", message: "Receipt analysis could not be completed." },
    });
    expect(run).toHaveBeenCalledOnce();
  });

  test("prepares a 5 MiB receipt before sending it to Gemma", async () => {
    const { partyId, owner } = await boostedParty();
    const bytes = Buffer.alloc(5 * 1024 * 1024);
    bytes.set([0xff, 0xd8, 0xff]);
    const large = `data:image/jpeg;base64,${bytes.toString("base64")}`;
    const response = await harness.requestReceipt(partyId, large, owner.cookie);
    expect(response.status).toBe(200);
    expect(images.input).toHaveBeenCalledOnce();
    expect(gemmaInput().messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "user",
          content: [
            { type: "image_url", image_url: { url: images.preparedImage, detail: "high" } },
          ],
        }),
      ]),
    );
    expect(run).toHaveBeenCalledOnce();
  });

  test("keeps image processing failures private and never invokes AI", async () => {
    const { partyId, owner } = await boostedParty();
    images.info.mockRejectedValue(new Error("Private image processing diagnostics"));
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    expect(response.status).toBe(503);
    expect(response.headers.get("Server-Timing")).toContain("image;dur=");
    expect(response.headers.get("Server-Timing")).not.toContain("extraction");
    await expect(response.json()).resolves.toEqual({
      error: { code: "unavailable", message: "Receipt analysis could not be completed." },
    });
    expect(run).not.toHaveBeenCalled();
  });

  test("fails closed when the Images binding is unavailable", async () => {
    const { partyId, owner } = await boostedParty();
    delete harness.env.IMAGES;
    expect((await harness.requestReceipt(partyId, image, owner.cookie)).status).toBe(503);
    expect(run).not.toHaveBeenCalled();
  });

  test("preserves multilingual receipt fields from Gemma chat completions", async () => {
    const { partyId, owner } = await boostedParty();

    const multilingualReceipt = {
      merchantName: "東京マーケット / سوق",
      titleSuggestions: [],
      total: "12.34",
      currency: "JPY",
      currencyEvidence: null,
      currencyEvidenceSource: null,
      items: [
        { name: "りんご / تفاح", quantity: "0,750 kg", unitPrice: "2.490", lineTotal: "1.87" },
      ],
    };

    run.mockResolvedValueOnce(completion(JSON.stringify(multilingualReceipt)));

    const response = await harness.requestReceipt(partyId, image, owner.cookie, "en", {
      includeItems: true,
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("Server-Timing")).not.toContain("verification");
    await expect(response.json()).resolves.toEqual(multilingualReceipt);
    expect(run).toHaveBeenCalledExactlyOnceWith(
      "@cf/google/gemma-4-26b-a4b-it",
      expect.objectContaining({
        messages: expect.arrayContaining([
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: images.preparedImage, detail: "high" } },
            ],
          },
        ]),
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "receipt",
            strict: true,
            schema: expect.objectContaining({ type: "object" }),
          },
        },
        max_completion_tokens: 8192,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
        store: false,
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
  test.each(["en", "es"] as const)(
    "keeps receipt-language and %s title choices in ranked order",
    async (locale) => {
      const { partyId, owner } = await boostedParty();

      const titledReceipt = {
        ...receipt,
        titleSuggestions:
          locale === "en" ? ["Cafetería", "Coffee", "Cafés"] : ["コーヒー", "Café", "喫茶店"],
      };

      run.mockResolvedValueOnce(completion(JSON.stringify(titledReceipt)));
      const response = await harness.requestReceipt(partyId, image, owner.cookie, locale);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual(titledReceipt);
      expect(gemmaInput().messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            role: "system",
            content: expect.stringContaining(
              `The app language is ${locale === "es" ? "Spanish" : "English"}. Prefer the receipt language for the first title and include an app-language alternative when different.`,
            ),
          }),
          expect.objectContaining({
            role: "system",
            content: expect.stringContaining("consider the printed transaction date and time"),
          }),
          expect.objectContaining({
            role: "system",
            content: expect.stringContaining(
              'For a receipt from Spain printed at 18:00 with coffees, prefer "Cafés" / "Coffee" or "Cafetería", not "Desayuno" / "Breakfast".',
            ),
          }),
          expect.objectContaining({
            role: "system",
            content: expect.stringContaining(
              "Never use the current time, upload time or app language to guess when or where the purchase happened.",
            ),
          }),
        ]),
      );
    },
  );
  test("returns literal foreign-currency evidence and prompts conservatively", async () => {
    const { partyId, owner } = await boostedParty();
    harness.documents.get(partyId)!.currency = "GBP";
    const foreign = { ...receipt, currency: "USD", currencyEvidence: "US$" };
    run.mockResolvedValueOnce(completion(JSON.stringify(foreign)));
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    await expect(response.json()).resolves.toEqual(foreign);
    const system = gemmaInput().messages?.[0];
    expect(system).toMatchObject({
      content: expect.stringContaining("The party currency is GBP. Use it only to compare"),
    });
    expect(run).toHaveBeenCalledOnce();
    expect(system).toMatchObject({
      role: "system",
      content: expect.stringContaining(
        "A clear printed code or unambiguous currency marker takes priority",
      ),
    });
    expect(system).toMatchObject({
      content: expect.stringContaining("combining the address, city/region/country"),
    });
    expect(system).toMatchObject({
      content: expect.stringContaining("a language used across many countries needs other hints"),
    });
    expect(system).toMatchObject({
      content: expect.stringContaining("Do not hardcode a language-to-currency rule"),
    });
  });
  test.each([
    ["USD", "El Paso, TX 79925"],
    ["USD", "USD $12.34"],
    ["XCD", "EC$12.34"],
    ["WST", "WS$12.34"],
    ["KRW", "Seoul, KR 04524"],
    ["RSD", "Belgrade, RS 11000"],
    ["USD", "USD 12.40 (all taxes included)"],
    ["USD", "USD 12.40, all taxes included"],
    ["EUR", "€"],
    ["EUR", "€ 12.40"],
    ["EUR", "GRAND TOTAL: 12.40 €"],
    ["INR", "₹"],
    ["SEK", "GRAND TOTAL: 12.40 kr (Stockholm)"],
  ])("returns %s with supporting receipt clues in %s", async (currency, currencyEvidence) => {
    const { partyId, owner } = await boostedParty();

    const inferred = {
      ...receipt,
      currency,
      currencyEvidence,
      currencyEvidenceSource: "context",
    };

    run.mockResolvedValueOnce(completion(JSON.stringify(inferred)));
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(inferred);
    expect(run).toHaveBeenCalledOnce();
  });

  test.each([
    ["printed", "€12.40 / $13.50", "EUR"],
    ["context", "€12.40 / $13.50", "EUR"],
    ["context", "US$5.00 / EC$13.50"],
    ["printed", "US$5.00 / EC$13.50"],
    ["context", "WS$13.50"],
    ["context", "Seoul, KR 04524 / 140 kr", "KRW"],
    ["printed", "€"],
    ["context", "€"],
    ["context", "USD / cad"],
    ["context", "12.40CA$"],
    ["context", "TOTAL: 12.40 TRY"],
    ["context", "TOTAL: 12.40 ALL"],
    ["context", "12.40 kr"],
    ["context", "TOTAL: 12.40 kr"],
    ["context", "GRAND TOTAL: 12.40 kr"],
    ["context", "GRAND TOTAL: 12.40 €"],
    ["context", "Rs. 12.40"],
    ["printed", "TOTAL: ALL 12.40"],
  ])(
    "withholds a full receipt total when %s evidence %s cannot support the currency",
    async (currencyEvidenceSource, currencyEvidence, currency = "USD") => {
      const { partyId, owner } = await boostedParty();

      const conflict = {
        ...receipt,
        currency,
        total: "13.50",
        currencyEvidence,
        currencyEvidenceSource,
      };

      run.mockResolvedValueOnce(completion(JSON.stringify(conflict)));

      const response = await harness.requestReceipt(partyId, image, owner.cookie);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        ...receipt,
        total: null,
        currency: null,
        currencyEvidence: null,
        currencyEvidenceSource: null,
      });
      expect(run).toHaveBeenCalledOnce();
    },
  );

  test("does not expose ambiguous evidence as a confident currency marker", async () => {
    const { partyId, owner } = await boostedParty();
    run.mockResolvedValueOnce(
      completion(JSON.stringify({ ...receipt, currency: "USD", currencyEvidence: "$" })),
    );
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    await expect(response.json()).resolves.toMatchObject({
      currency: "USD",
      currencyEvidence: null,
      currencyEvidenceSource: null,
    });
  });
  test("sanitizes a failed full extraction without retrying", async () => {
    const { partyId, owner } = await boostedParty();
    run.mockRejectedValueOnce(new Error("Private image and provider diagnostics"));
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    expect(response.status).toBe(503);
    expect(run).toHaveBeenCalledOnce();
    expect(response.headers.get("Server-Timing")).not.toContain("verification");
    await expect(response.json()).resolves.toEqual({
      error: { code: "unavailable", message: "Receipt analysis could not be completed." },
    });
  });
  test.each(["length", "content_filter", "tool_calls"])(
    "rejects a Gemma completion stopped by %s",
    async (finishReason) => {
      const { partyId, owner } = await boostedParty();
      run.mockResolvedValueOnce(completion(JSON.stringify(receipt), finishReason));
      const response = await harness.requestReceipt(partyId, image, owner.cookie);
      expect(response.status).toBe(503);
    },
  );
  test("rejects refusals without exposing provider content", async () => {
    const { partyId, owner } = await boostedParty();
    run.mockResolvedValueOnce({
      choices: [
        { finish_reason: "stop", message: { content: null, refusal: "Private provider response" } },
      ],
    });
    const response = await harness.requestReceipt(partyId, image, owner.cookie);
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: { code: "unavailable", message: "Receipt analysis could not be completed." },
    });
  });
  test.each(["inactive", "owner_left", "transferred", "verification_unavailable"])(
    "denies AI when Boost is %s",
    async (state) => {
      const { partyId, owner } = await boostedParty();
      const member = await harness.createUser();
      member.join(partyId);

      if (state === "inactive") harness.customers.set(owner.id, "inactive");

      if (state === "owner_left") owner.leave(partyId);

      if (state === "transferred")
        await harness.env.DB.prepare(
          "UPDATE party_boost SET partyDocumentId = ? WHERE ownerUserId = ?",
        )
          .bind(harness.createParty(), owner.id)
          .run();

      if (state === "verification_unavailable") harness.setRevenueCatStatus(503);
      const response = await harness.requestReceipt(partyId, image, member.cookie);
      expect(response.status).toBe(state === "verification_unavailable" ? 503 : 403);
      expect(run).not.toHaveBeenCalled();
    },
  );
  test("rejects malformed images and oversized requests before AI", async () => {
    const user = await harness.createUser();
    const partyId = harness.createParty();
    expect(
      (await harness.requestReceipt(partyId, "data:image/jpeg;base64,aGVsbG8=", user.cookie))
        .status,
    ).toBe(400);
    expect(
      (
        await harness.requestReceipt(
          partyId,
          "x".repeat(MAX_RECEIPT_REQUEST_BYTES + 1),
          user.cookie,
        )
      ).status,
    ).toBe(413);
    expect(run).not.toHaveBeenCalled();
  });
  test("rate limits signed-in callers before entitlement or AI work", async () => {
    const user = await harness.createUser();
    limit.mockResolvedValue({ success: false });
    const response = await harness.requestReceipt(harness.createParty(), image, user.cookie);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(limit).toHaveBeenCalledWith({ key: user.id });
    expect(run).not.toHaveBeenCalled();
  });
  test.each([
    "bad json",
    JSON.stringify({ ...receipt, items: [{ ...receipt.items[0], unitPrice: 2.49 }] }),
    JSON.stringify({ ...receipt, total: 12.34 }),
    JSON.stringify({ ...receipt, total: "NaN" }),
    JSON.stringify({ ...receipt, currencyEvidence: { confidence: 0.99 } }),
    JSON.stringify({ ...receipt, titleSuggestions: ["Cafetería", "Coffee", "Cafés", "Café"] }),
  ])("sanitizes invalid provider responses", async (response) => {
    const { partyId, owner } = await boostedParty();
    run.mockResolvedValueOnce(completion(response));
    const result = await harness.requestReceipt(partyId, image, owner.cookie);
    expect(result.status).toBe(503);
    expect(run).toHaveBeenCalledOnce();
    await expect(result.json()).resolves.toEqual({
      error: { code: "unavailable", message: "Receipt analysis could not be completed." },
    });
  });
});

function completion(content: string, finishReason = "stop") {
  return {
    choices: [
      {
        index: 0,
        finish_reason: finishReason,
        message: { role: "assistant", content, refusal: null },
      },
    ],
  };
}
