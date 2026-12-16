import { describe, expect, test } from "vite-plus/test";
import { isTrustedOrigin } from "./auth-origins";

describe("auth origin trust", () => {
  test("trusts production and horusdev Worker origins", () => {
    expect(isTrustedOrigin("https://trizum.app", {})).toBe(true);
    expect(isTrustedOrigin("https://trizum.horusdev.workers.dev", {})).toBe(true);
    expect(isTrustedOrigin("https://pr-190-trizum.horusdev.workers.dev", {})).toBe(true);
    expect(isTrustedOrigin("https://another-worker.horusdev.workers.dev", {})).toBe(true);
  });

  test("rejects provider-wide preview origins", () => {
    expect(isTrustedOrigin("https://example.workers.dev", {})).toBe(false);
    expect(isTrustedOrigin("https://pr-190-example.workers.dev", {})).toBe(false);
    expect(isTrustedOrigin("https://trizum.pages.dev", {})).toBe(false);
    expect(isTrustedOrigin("https://pr-190-trizum.pages.dev", {})).toBe(false);
  });

  test("isolates localhost subdomains by scheme, host and port", () => {
    const local = new URL("https://branch.trizum.localhost:8443/api/auth/get-session");
    expect(isTrustedOrigin(local.origin, {}, local)).toBe(true);
    expect(isTrustedOrigin("https://other.trizum.localhost:8443", {}, local)).toBe(false);
    expect(isTrustedOrigin("http://branch.trizum.localhost:8443", {}, local)).toBe(false);
    expect(isTrustedOrigin("https://branch.trizum.localhost", {}, local)).toBe(false);
    expect(isTrustedOrigin(local.origin, {}, new URL("https://trizum.app"))).toBe(false);

    for (const host of ["notlocalhost", "localhost.example", "trizum.localhost.example"]) {
      const url = new URL(`https://${host}`);
      expect(isTrustedOrigin(url.origin, {}, url)).toBe(false);
    }
  });

  test("keeps local app origins available for development", () => {
    expect(isTrustedOrigin("http://localhost", {})).toBe(true);
    expect(isTrustedOrigin("https://localhost", {})).toBe(true);
    expect(isTrustedOrigin("http://localhost:5173", {})).toBe(true);
    expect(isTrustedOrigin("http://localhost:8787", {})).toBe(true);
    expect(isTrustedOrigin("ionic://localhost", {})).toBe(true);
    expect(isTrustedOrigin("capacitor://localhost", {})).toBe(true);
  });

  test.each([80, 81])("trusts the current loopback origin on port %i", (port) => {
    const local = new URL(`http://127.0.0.1:${port}/api/auth/get-session`);
    expect(isTrustedOrigin(local.origin, {}, local)).toBe(true);
    expect(isTrustedOrigin("http://127.0.0.1:82", {}, local)).toBe(false);
    expect(isTrustedOrigin(local.origin, {}, new URL("https://trizum.app"))).toBe(false);
  });
});
