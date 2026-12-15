import { createMemoryHistory } from "@trizum/router";
import { describe, expect, test } from "vite-plus/test";
import { createReceiptHandoff, prepareSharedReceipt } from "./sharedReceipt";

function setup() {
  const history = createMemoryHistory({ initialEntries: ["/"] });
  const handoff = createReceiptHandoff();
  const photo = { id: crypto.randomUUID(), image: "private-photo", blob: new Blob() };
  handoff.open(photo, history);

  return { history, handoff, photo };
}

describe("receipt sharing", () => {
  test("only the chosen party can claim the photo and history contains no image", () => {
    const { history, handoff, photo } = setup();
    expect(JSON.stringify(history.location)).not.toContain(photo.image);
    expect(handoff.read(photo.id)).toBe(photo);
    expect(handoff.read(photo.id, "trip")).toBeUndefined();
    expect(handoff.select(photo.id, "trip")).toBe(true);
    expect(handoff.select(photo.id, "family")).toBe(false);
    history.replace(`/party/trip/add?receipt=${photo.id}`);
    expect(handoff.read(photo.id, "family")).toBeUndefined();
    expect(handoff.read(photo.id, "trip")).toBe(photo);
    handoff.consume(photo.id);
    expect(handoff.read(photo.id, "trip")).toBeUndefined();
  });

  test("replacing or abandoning a photo cannot restore it on forward navigation", () => {
    const { history, handoff, photo } = setup();
    const next = { ...photo, id: crypto.randomUUID() };
    handoff.open(next, history);
    expect(handoff.read(photo.id)).toBeUndefined();
    expect(handoff.select(photo.id, "trip")).toBe(false);
    expect(history.length).toBe(2);
    history.back();
    history.forward();
    expect(handoff.read(next.id)).toBeUndefined();
  });

  test("rejects empty, non-image, and oversized input before decoding", async () => {
    for (const file of [
      new File([], "empty.jpg", { type: "image/jpeg" }),
      new File(["text"], "fake.jpg", { type: "text/plain" }),
      new File([new ArrayBuffer(16 * 1024 * 1024 + 1)], "big.jpg", { type: "image/jpeg" }),
    ]) {
      await expect(prepareSharedReceipt(file)).rejects.toThrow("Unsupported shared photo");
    }
  });
});
