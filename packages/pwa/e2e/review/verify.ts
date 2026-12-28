/// <reference types="node" />

import { spawn } from "node:child_process";
import { copyFile, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";

// Exercise a generated comparison in isolation. Never send test notes to the
// reviewer's service or use their browser profile.
const root = await mkdtemp(join(tmpdir(), "trizum-review-"));
const source = process.argv[2];

if (!source) throw new Error("Provide the directory containing review.html");

const server = spawn(
  process.execPath,
  [fileURLToPath(new URL("./feedback.ts", import.meta.url)), root],
  {
    env: { ...process.env, REVIEW_HOST: "127.0.0.1", REVIEW_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  },
);

try {
  const [output] = await once(server.stdout, "data");
  const url = output.toString().trim();
  await copyFile(join(source, "review.html"), join(root, "review.html"));
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage();
    await page.goto(url + "#dark/party-menu");
    const note = page.getByRole("textbox", { name: "Feedback", exact: true });
    const decision = page.locator("#decision");
    const approve = page.locator("#approve");
    const send = page.locator("#send");
    await expect(page.locator("figure img")).toHaveCount(2);
    await approve.click();
    await expect(decision).toHaveText("Approved");
    await approve.click();
    await expect(decision).toHaveText("Unreviewed");
    await note.fill("Keep the spacing");
    await approve.click();
    await expect(decision).toHaveText("Approved · minor changes");
    await page.locator('nav a[href="#dark/home-menu"]').click();
    await note.fill("Please shorten the label");
    await expect(decision).toHaveText("Needs changes");
    await page.locator("#filter").selectOption("notes");
    await page.reload();
    await expect(note).toHaveValue("Please shorten the label");
    await expect(page.locator("nav a")).toHaveCount(2);
    await page.locator("#filter").selectOption("minor");
    await expect(note).toHaveValue("Keep the spacing");
    await expect(page.locator("nav a")).toHaveCount(1);
    const endpoint = new URL("feedback", url).href;
    const before = await page.request.get(endpoint);
    expect(await before.json()).toEqual([]);
    await send.click();
    await expect(page.locator("#save")).toContainText("Feedback sent");
    const saved = JSON.parse(await readFile(join(root, "feedback.json"), "utf8"));
    expect(saved).toHaveLength(2);
    expect(saved).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "dark/party-menu",
          decision: "approved-minor-changes",
          text: "Keep the spacing",
        }),
        expect.objectContaining({
          id: "dark/home-menu",
          decision: "needs-changes",
          text: "Please shorten the label",
        }),
      ]),
    );
    const second = await browser.newPage();
    await second.goto(url + "#dark/home-menu");
    await expect(second.locator("#note")).toHaveValue("Please shorten the label");
    // Both reviewers start at the same revision. The second saves first.
    await page.locator("#filter").selectOption("all");
    await note.fill("Independent party note");
    await page.locator('nav a[href="#dark/home-menu"]').click();
    await note.fill("Stale home note");
    await second.locator("#note").fill("Newer home note");
    await second.locator("#send").click();
    await expect(second.locator("#save")).toContainText("Feedback sent");
    await send.click();
    const conflict = page.getByRole("dialog", { name: "Feedback conflict" });
    await expect(conflict).toContainText("Newer home note");
    await expect(conflict).toContainText("Stale home note");
    await page.keyboard.press("Escape");
    await expect(note).toHaveValue("Stale home note");
    await expect(page.locator("#unsent")).toHaveText("(2)");
    await send.click();
    await conflict.getByRole("button", { name: "Use saved feedback" }).click();
    await expect(note).toHaveValue("Newer home note");
    await expect(page.locator("#unsent")).toHaveText("(1)");
    await page.reload();
    await expect(note).toHaveValue("Newer home note");
    await send.click();
    await expect(page.locator("#save")).toContainText("Feedback sent");
    const retried = await page.request.get(endpoint);
    expect(await retried.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "dark/party-menu", text: "Independent party note" }),
        expect.objectContaining({ id: "dark/home-menu", text: "Newer home note" }),
      ]),
    );
    await note.fill("Local revision");
    await second.locator("#note").clear();
    await expect(second.locator("#decision")).toHaveText("Unreviewed");
    await second.locator("#send").click();
    await expect(second.locator("#save")).toContainText("Feedback sent");
    const after = await page.request.get(endpoint);
    expect(await after.json()).toContainEqual(
      expect.objectContaining({ id: "dark/home-menu", decision: "unreviewed" }),
    );
    await send.click();
    await conflict.getByRole("button", { name: "Keep my draft" }).click();
    await expect(note).toHaveValue("Local revision");
    await expect(page.locator("#save")).toContainText("Resolved");
    await send.click();
    await expect(page.locator("#save")).toContainText("Feedback sent");
    await second.reload();
    await expect(second.locator("#note")).toHaveValue("Local revision");
  } finally {
    await browser.close();
  }
} finally {
  server.kill();
  await rm(root, { recursive: true, force: true });
}
