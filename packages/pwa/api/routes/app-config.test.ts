import { describe, expect, test } from "vite-plus/test";
import { appConfigSchema } from "../../src/lib/api/appConfigContract";
import { app } from "../worker";
import { createAppConfigRoute, parseForceUpdateUpToVersion } from "./app-config";

function request(env: { FORCE_UPDATE_UP_TO_VERSION?: string }) {
  return createAppConfigRoute({ latestVersion: "1.18.0" }).request("https://trizum.test/", {}, env);
}

describe("app config Worker", () => {
  test("returns the configured limit and the Worker's own version", async () => {
    const response = await request({ FORCE_UPDATE_UP_TO_VERSION: "1.15.0" });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    expect(await response.json()).toEqual({
      forceUpdateUpToVersion: "1.15.0",
      latestVersion: "1.18.0",
    });
  });

  test.each([undefined, "", "   ", "latest", "1.15", "1.15.0-beta.1", "v1.15.0", "1.15.0.1"])(
    "turns forced updates off for %j",
    async (value) => {
      const response = await request({ FORCE_UPDATE_UP_TO_VERSION: value });

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        forceUpdateUpToVersion: null,
        latestVersion: "1.18.0",
      });
    },
  );

  test("tolerates surrounding whitespace in the configured limit", () => {
    expect(parseForceUpdateUpToVersion(" 1.15.0\n")).toBe("1.15.0");
  });

  test("serves the build version from the assembled Worker without credentials", async () => {
    const response = await app.request(
      "https://trizum.test/api/app-config",
      { headers: { Origin: "capacitor://localhost" } },
      { FORCE_UPDATE_UP_TO_VERSION: "" },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("capacitor://localhost");

    const config = appConfigSchema.parse(await response.json());

    expect(config.latestVersion).toBe(import.meta.env.VITE_APP_VERSION);
    expect(config.forceUpdateUpToVersion).toBeNull();
  });
});
