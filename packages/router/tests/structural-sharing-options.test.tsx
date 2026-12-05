/* oxlint-disable anti-slop/no-module-mocking -- These hooks read the router from React context; mocking it checks option forwarding without mounting a router. */
import { beforeEach, expect, test, vi } from "vitest";
import { useMatch } from "../src/use-match";
import { useMatches } from "../src/matches";
import { useLoaderDeps } from "../src/use-loader-deps";
import { useRouterState } from "../src/use-router-state";
import type * as React from "react";

vi.mock("../src/use-router", () => ({
  useRouter: () => ({}),
}));

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useContext: () => undefined,
}));

vi.mock("../src/use-router-state", () => ({
  useRouterState: vi.fn<() => undefined>(() => undefined),
}));

beforeEach(() => {
  vi.mocked(useRouterState).mockClear();
});

test("useMatch forwards structural sharing", () => {
  useMatch({
    strict: false,
    shouldThrow: false,
    structuralSharing: true,
  });

  expect(useRouterState).toHaveBeenCalledWith(expect.objectContaining({ structuralSharing: true }));
});

test("useMatches forwards structural sharing", () => {
  useMatches({ structuralSharing: true });

  expect(useRouterState).toHaveBeenCalledWith(expect.objectContaining({ structuralSharing: true }));
});

test("useLoaderDeps forwards structural sharing", () => {
  useLoaderDeps({
    strict: false,
    shouldThrow: false,
    structuralSharing: true,
  } as any);

  expect(useRouterState).toHaveBeenCalledWith(expect.objectContaining({ structuralSharing: true }));
});
