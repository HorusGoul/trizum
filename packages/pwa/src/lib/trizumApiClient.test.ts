import { generateAutomergeUrl, parseAutomergeUrl } from "@automerge/automerge-repo/slim";
import { describe, expect, test, vi } from "vite-plus/test";
import type { PartyBoostStatus } from "./api/premiumContract.ts";
import { createTrizumApiClient, PartyBoostApiError } from "./trizumApiClient.ts";

describe("TrizumApiClient", () => {
  test.each([undefined, true, false])(
    "posts receipt images with includeItems=%s and validates extracted information",
    async (includeItems) => {
      const partyDocumentId = createDocumentId();
      const image = "data:image/jpeg;base64,/9j/AA==";

      const receipt = {
        merchantName: "Market",
        titleSuggestions: [],
        total: "1.23",
        currency: null,
        currencyEvidence: null,
        currencyEvidenceSource: null,
        items: [],
      };

      const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
        const request = new Request(input, init);
        expect(request.method).toBe("POST");
        expect(new URL(request.url).pathname).toBe("/api/premium/receipts");
        await expect(request.json()).resolves.toEqual({
          partyDocumentId,
          image,
          locale: "en",
          includeItems: includeItems ?? true,
        });

        return Response.json(receipt);
      });

      const client = createTestClient(fetch);
      await expect(
        client.premium.analyzeReceipt(partyDocumentId, image, undefined, { includeItems }),
      ).resolves.toEqual(receipt);
      fetch.mockResolvedValueOnce(Response.json({ ...receipt, total: 1.23 }));
      await expect(client.premium.analyzeReceipt(partyDocumentId, image)).rejects.toThrow(
        "Invalid input",
      );
    },
  );
  test("gets Party Boost status through the typed transport", async () => {
    const partyDocumentId = createDocumentId();
    const status = createPartyBoostStatus(partyDocumentId);

    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const request = new Request(input, init);
      expect(request.method).toBe("GET");
      expect(new URL(request.url).pathname).toBe("/api/premium/party-boost");
      expect(new URL(request.url).searchParams.get("partyDocumentId")).toBe(partyDocumentId);

      return Response.json(status);
    });

    const client = createTestClient(fetch);

    await expect(client.premium.getPartyBoostStatus(partyDocumentId)).resolves.toEqual(status);
    expect(fetch).toHaveBeenCalledOnce();
  });

  test("activates Party Boost with a validated JSON request", async () => {
    const partyDocumentId = createDocumentId();
    const status = createPartyBoostStatus(partyDocumentId);

    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const request = new Request(input, init);
      expect(request.method).toBe("PUT");
      expect(request.headers.get("Content-Type")).toBe("application/json");
      await expect(request.json()).resolves.toEqual({ partyDocumentId });

      return Response.json(status);
    });

    const client = createTestClient(fetch);

    await expect(client.premium.activatePartyBoost(partyDocumentId)).resolves.toEqual(status);
  });

  test("maps typed error responses to PartyBoostApiError", async () => {
    const transferableAt = Date.now() + 60_000;

    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json(
        {
          error: {
            code: "transfer_locked",
            message: "Party Boost can only move once every seven days.",
            transferableAt,
          },
        },
        { status: 409 },
      ),
    );

    const client = createTestClient(fetch);

    const request = client.premium.activatePartyBoost(createDocumentId());
    await expect(request).rejects.toMatchObject({
      code: "transfer_locked",
      transferableAt,
    });
    await expect(request).rejects.toBeInstanceOf(PartyBoostApiError);
  });

  test("evaluates feature flags through the authenticated transport", async () => {
    const controller = new AbortController();

    const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
      const request = new Request(input, init);

      expect(request.method).toBe("POST");
      expect(request.url).toBe("https://trizum.app/api/flags");
      expect(await request.json()).toEqual({ context: { platform: "ios", locale: "es" } });

      return Response.json({
        userId: "user-alice",
        latestVersion: "1.18.0",
        flags: { newBalances: { value: true } },
      });
    });

    const publicFetch = vi.fn<typeof globalThis.fetch>(async () =>
      Response.json({ error: "Wrong transport" }, { status: 500 }),
    );

    const client = createTrizumApiClient({
      baseUrl: () => "https://trizum.app",
      fetch,
      publicFetch,
    });

    await expect(
      client.featureFlags.evaluate(
        { context: { platform: "ios", locale: "es" } },
        controller.signal,
      ),
    ).resolves.toEqual({
      userId: "user-alice",
      latestVersion: "1.18.0",
      flags: { newBalances: { value: true } },
    });
    expect(fetch.mock.calls[0]?.[1]?.signal).toBe(controller.signal);

    fetch.mockResolvedValueOnce(Response.json({ flags: {} }));
    await expect(
      client.featureFlags.evaluate({ context: { platform: "web" } }),
    ).rejects.toBeInstanceOf(Error);

    fetch.mockResolvedValueOnce(Response.json({ userId: null, flags: [] }));
    await expect(
      client.featureFlags.evaluate({ context: { platform: "web" } }),
    ).rejects.toBeInstanceOf(Error);

    // One malformed entry is dropped on its own; its healthy siblings still apply.
    fetch.mockResolvedValueOnce(
      Response.json({
        userId: null,
        latestVersion: "soon",
        flags: {
          newBalances: { value: true, reason: "SPLIT" },
          checkoutCopy: { value: ["not", "a", "flag", "value"] },
          syncBatchSize: { value: 5, errorCode: "NOT_AN_OPENFEATURE_CODE" },
          receiptLimits: { value: { perMinute: 3 } },
        },
      }),
    );
    await expect(client.featureFlags.evaluate({ context: { platform: "web" } })).resolves.toEqual({
      userId: null,
      flags: {
        newBalances: { value: true, reason: "SPLIT" },
        receiptLimits: { value: { perMinute: 3 } },
      },
    });

    fetch.mockResolvedValueOnce(Response.json({ error: "Unavailable" }, { status: 503 }));
    await expect(client.featureFlags.evaluate({ context: { platform: "web" } })).rejects.toThrow(
      "Feature flags are unavailable",
    );
    expect(fetch).toHaveBeenCalledTimes(5);
    // Signed-in evaluations need the session, which only the authenticated transport carries.
    expect(publicFetch).not.toHaveBeenCalled();
  });

  test("rejects malformed successful responses", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ isPremium: true }));
    const client = createTestClient(fetch);

    await expect(client.premium.getPartyBoostStatus(createDocumentId())).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});

function createTestClient(fetch: typeof globalThis.fetch) {
  return createTrizumApiClient({
    baseUrl: () => "https://trizum.app",
    fetch,
  });
}

function createDocumentId() {
  return parseAutomergeUrl(generateAutomergeUrl()).documentId;
}

function createPartyBoostStatus(partyDocumentId: string): PartyBoostStatus {
  return {
    currentUser: {
      assignment: {
        active: true,
        assignedAt: 1,
        partyDocumentId,
        revocationReason: null,
        revokedAt: null,
        transferableAt: 2,
      },
      isPremium: true,
    },
    party: {
      isBoosted: true,
      isBoostedByCurrentUser: true,
    },
  };
}
