import { describe, expect, test, vi } from "vite-plus/test";
import { createMobileReleaseApkCheck, getMobileReleaseUrl } from "./mobileRelease.ts";

const apiUrl =
  "https://api.github.com/repos/HorusGoul/trizum/releases/tags/%40trizum%2Fmobile%401.18.0";

function release(assets: string[], { state = "uploaded", size = 1_024 } = {}) {
  return Response.json({
    tag_name: "@trizum/mobile@1.18.0",
    assets: assets.map((name) => ({ name, state, size })),
  });
}

describe("mobile release APK check", () => {
  test("links the release page for a version", () => {
    expect(getMobileReleaseUrl("1.18.0")).toBe(
      "https://github.com/HorusGoul/trizum/releases/tag/%40trizum%2Fmobile%401.18.0",
    );
  });

  test("asks the public API without credentials and finds an attached APK", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      release(["trizum-mobile-1.18.0-signed.aab", "trizum-mobile-1.18.0-signed.apk"]),
    );

    await expect(createMobileReleaseApkCheck({ fetch })("1.18.0")).resolves.toBe(true);

    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(apiUrl);
    expect(init).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
    expect(new Headers(init?.headers).get("authorization")).toBeNull();
  });

  test.each([
    ["a release without assets", async () => release([])],
    ["a release with only an AAB", async () => release(["trizum-mobile-1.18.0-signed.aab"])],
    ["an APK still uploading", async () => release(["trizum.apk"], { state: "starter", size: 0 })],
    ["an empty APK", async () => release(["trizum.apk"], { size: 0 })],
    ["a missing release", async () => Response.json({ message: "Not Found" }, { status: 404 })],
  ])("reports no APK for %s", async (_name, respond) => {
    await expect(createMobileReleaseApkCheck({ fetch: respond })("1.18.0")).resolves.toBe(false);
  });

  test.each([
    ["a rate limit", async () => Response.json({ message: "rate limit" }, { status: 403 })],
    ["a malformed body", async () => Response.json({ assets: "none" })],
    ["a network failure", async () => Promise.reject(new TypeError("Failed to fetch"))],
  ])("allows an immediate retry after %s", async (_name, respond) => {
    const fetch = vi
      .fn<typeof globalThis.fetch>(async () => release(["trizum.apk"]))
      .mockImplementationOnce(respond);

    const check = createMobileReleaseApkCheck({ fetch });

    await expect(check("1.18.0")).resolves.toBeNull();
    await expect(check("1.18.0")).resolves.toBe(true);
  });

  test("gives up after the timeout", async () => {
    vi.useFakeTimers();

    try {
      const fetch = vi.fn<typeof globalThis.fetch>(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () =>
              reject(new DOMException("", "AbortError")),
            );
          }),
      );

      const result = createMobileReleaseApkCheck({ fetch, timeoutMs: 1_000 })("1.18.0");
      await vi.advanceTimersByTimeAsync(1_000);

      await expect(result).resolves.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  test("remembers an answer and re-checks only after a while", async () => {
    let time = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(async () => release([]));
    const hasApk = createMobileReleaseApkCheck({ fetch, now: () => time });

    await expect(hasApk("1.18.0")).resolves.toBe(false);
    await expect(hasApk("1.18.0")).resolves.toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);

    time += 15 * 60_000;
    fetch.mockImplementation(async () => release(["trizum.apk"]));
    await expect(hasApk("1.18.0")).resolves.toBe(true);
    await expect(hasApk("1.18.0")).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);

    // A withdrawn APK stops counting too.
    time += 15 * 60_000;
    fetch.mockImplementation(async () => release([]));
    await expect(hasApk("1.18.0")).resolves.toBe(false);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
