// @vitest-environment jsdom

import { i18n } from "@lingui/core";
import { MotionConfig } from "motion/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { calculatePartyWrapped } from "#src/lib/partyWrapped.ts";
import type { Expense } from "#src/models/expense.ts";
import type { PartyParticipant } from "#src/models/party.ts";
import { buildWrappedShareCards, createWrappedFormatters } from "./wrappedContent.ts";
import { CountdownSlide } from "./WrappedSlides.tsx";

i18n.load("en", {});

i18n.activate("en");

const PARTICIPANTS = {
  alice: { id: "alice", name: "Alice" },
  bob: { id: "bob", name: "Bob" },
} satisfies Record<string, PartyParticipant>;

const BILL: Expense = {
  id: "e1",
  name: "Dinner",
  paidAt: new Date(2026, 4, 10),
  paidBy: { alice: 4000 },
  shares: {
    alice: { type: "divide", value: 1 },
    bob: { type: "divide", value: 1 },
  },
  photos: [],
  __hash: "e1",
};

const noop = () => {};

class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", StubResizeObserver);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });

  container?.remove();
  container = null;
  root = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CountdownSlide live wall-clock tracking", () => {
  it("counts down to the absolute year boundary across delayed mount, revisit, and midnight", () => {
    vi.useFakeTimers();

    const openedAt = new Date(2026, 11, 31, 23, 59, 0);

    vi.setSystemTime(openedAt);

    const wrapped = calculatePartyWrapped({
      expenses: [BILL],
      participants: PARTICIPANTS,
      currentParticipantId: "alice",
      year: 2026,
      now: openedAt,
    });

    const format = createWrappedFormatters("en-US", "EUR");
    const party = { name: "Lisbon", symbol: "🚋", participants: PARTICIPANTS };
    const cards = buildWrappedShareCards({ wrapped, party, format });
    const countdownCard = cards.find((card) => card.slideId === "countdown");

    expect(countdownCard).toBeDefined();

    // User spent 50s watching earlier slides before reaching the countdown at 23:59:50.
    vi.advanceTimersByTime(50_000);

    act(() => {
      root?.render(
        <MotionConfig reducedMotion="always">
          <CountdownSlide
            wrapped={wrapped}
            card={countdownCard!}
            format={format}
            party={party}
            onReplay={noop}
            onShare={noop}
          />
        </MotionConfig>,
      );
    });

    expect(container?.textContent).toContain("10");
    expect(container?.textContent).not.toContain("Happy 2027!");

    // Leaving and revisiting 5 seconds later continues from 05 seconds remaining.
    act(() => {
      root?.render(null);
    });

    vi.advanceTimersByTime(5_000);

    act(() => {
      root?.render(
        <MotionConfig reducedMotion="always">
          <CountdownSlide
            wrapped={wrapped}
            card={countdownCard!}
            format={format}
            party={party}
            onReplay={noop}
            onShare={noop}
          />
        </MotionConfig>,
      );
    });

    expect(container?.textContent).toContain("05");

    // Reaching midnight transitions cleanly to the completed state.
    act(() => {
      vi.advanceTimersByTime(5_500);
    });

    expect(container?.textContent).toContain("Happy 2027!");
    expect(container?.textContent).toContain("2026 is officially in the books");
    expect(container?.textContent).not.toContain("2026 isn't over yet");
  });
});
