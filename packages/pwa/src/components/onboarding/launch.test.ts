// @vitest-environment jsdom
import { afterEach, expect, it } from "vite-plus/test";
import { beginLaunch, consumeLaunch, markSeen, hasPendingLaunch } from "./launch.ts";

afterEach(() => {
  consumeLaunch();
  localStorage.clear();
});

it.each([
  "/join?code=abcd",
  "/settings/cloud-sync",
  "/?premium=true",
  "/?code=callback",
  "/#callback",
])("lets %s handle a cold entry", (path) => {
  beginLaunch(new URL(path, "https://trizum.app"));
  expect(hasPendingLaunch()).toBe(false);
});

it("an incoming native link defers the introduction to a later clean launch", () => {
  const home = new URL("https://trizum.app/");
  beginLaunch(home);
  expect(hasPendingLaunch()).toBe(true);
  consumeLaunch();
  expect(hasPendingLaunch()).toBe(false);
  beginLaunch(home);
  expect(hasPendingLaunch()).toBe(true);
  markSeen();
  beginLaunch(home);
  expect(hasPendingLaunch()).toBe(false);
});
