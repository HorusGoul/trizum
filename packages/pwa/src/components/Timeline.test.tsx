// @vitest-environment jsdom
import { usePartyTimeline } from "#src/hooks/useTimeline.ts";
import { filterTimeline } from "#src/lib/timelineFilter.ts";
import { I18nProvider } from "@lingui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { PwaUIProvider } from "./PwaUIProvider.tsx";
import { expect, test, vi } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import type { Party } from "#src/models/party.ts";
import type { TimelineRow } from "#src/models/timeline.ts";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Repo, generateAutomergeUrl, parseAutomergeUrl } from "@automerge/automerge-repo";
import { RepoContext } from "#src/lib/automerge/RepoContext.ts";
import { actorName } from "#src/lib/timelineLabels.ts";
import {
  coalesceTimeline,
  expenseCreated,
  timelineEntry,
  timelineChunk,
  type ExpenseChanges,
  type TimelineEntry,
} from "#src/models/timeline.ts";
import { EditFields } from "./TimelineDetails.tsx";
import { ExpenseHistory, TimelineRail } from "./Timeline.tsx";

const party: Party = {
  // SAFETY: This rendering fixture does not open a document.
  id: "party" as DocumentId,
  type: "party",
  currency: "EUR",
  name: "Lisbon",
  description: "",
  chunkRefs: [],
  participants: {
    a: { id: "a", name: "Sofia", personalMode: true },
    b: { id: "b", name: "Mateo" },
  },
};

test.each(["en", "es"] as const)(
  "renders a collaborative edit and a read-only join in %s",
  (locale) => {
    const rows: TimelineRow[] = [
      {
        id: "1",
        at: new Date(),
        actorId: "a",
        coActorIds: ["b"],
        type: "expense.updated",
        expenseId: "lunch",
        name: "Ramiro",
        count: 2,
        changes: { paidBy: { before: { b: 14650 }, after: { b: 16450 } } },
      },
      {
        id: "2",
        at: new Date(),
        type: "participant.joined",
        actorId: "c",
        participantId: "c",
        name: "Priya",
        count: 1,
      },
    ];

    const html = renderToStaticMarkup(
      <I18nProvider i18n={initializeI18n(locale)}>
        <TimelineRail party={party} rows={rows} restored={new Map()} onSelect={() => {}} />
      </I18nProvider>,
    );

    const root = new DOMParser().parseFromString(html, "text/html").body;
    expect(
      actorName(
        party,
        timelineEntry({ type: "participant.added", participantId: "a", name: "Sofia" }),
      ),
    ).toBe(locale === "en" ? "Someone" : "Alguien");
    expect(root.querySelectorAll("button")).toHaveLength(1);
    expect(root.textContent).toContain(
      locale === "en" ? "Sofia & Mateo edited Ramiro" : "Sofia y Mateo editaron Ramiro",
    );
    expect(root.textContent).toContain(
      locale === "en" ? "Priya joined the party" : "Priya se unió al Grupo",
    );
    expect(root.textContent).toContain("2×");
    expect(root.textContent).toContain("164,50");
  },
);

const paidBy = { before: { a: 1000 }, after: { b: 1000 } };
const share = { type: "divide", value: 1 } as const;
const shares = { before: { a: share, b: share }, after: { b: share } };

function update(changes: ExpenseChanges): TimelineEntry {
  return timelineEntry(
    { type: "expense.updated", expenseId: "lunch", name: "Lunch", changes },
    "a",
  );
}

test.each(["payer", "split", "both"])("renders financial details when reverting %s", (revert) => {
  const older = update({ paidBy, shares });

  const newer = update({
    ...(revert !== "split" && { paidBy: { before: paidBy.after, after: paidBy.before } }),
    ...(revert !== "payer" && { shares: { before: shares.after, after: shares.before } }),
  });

  const [row] = coalesceTimeline([newer, older]);

  if (row.type !== "expense.updated") throw new Error("Missing edit");
  expect(row.count).toBe(2);

  const html = renderToStaticMarkup(
    <I18nProvider i18n={initializeI18n("en")}>
      <EditFields party={party} actorId="a" entry={row} />
    </I18nProvider>,
  );

  const text = new DOMParser().parseFromString(html, "text/html").body.textContent;

  expect(text.includes("Your balance")).toBe(revert !== "both");
  expect(text).toContain(
    revert === "both" ? "No net changes" : revert === "payer" ? "Split · Sofia" : "Paid by",
  );
  expect(row.payer).toEqual(revert === "payer" ? paidBy.before : undefined);
  expect(row.split).toEqual(revert === "split" ? shares.before : undefined);
});

test.for([true, false])(
  "qualifies cached expense history count when older pages remain (%s)",
  async (hasMore, { onTestFinished }) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    const repo = new Repo({ network: [] });
    const container = document.createElement("div");
    const root = createRoot(container);
    onTestFinished(async () => {
      await act(async () => root.unmount());
      await repo.shutdown();
      vi.unstubAllGlobals();
    });

    const expense = {
      id: "lunch",
      name: "Lunch",
      paidAt: new Date(),
      paidBy: paidBy.before,
      shares: shares.before,
      photos: [],
      __hash: "",
    };

    const partyId = repo.create({}).documentId;

    const recent = repo.create(
      timelineChunk(partyId, partyId, [timelineEntry(expenseCreated(expense), "a")]),
    );

    const older = parseAutomergeUrl(generateAutomergeUrl()).documentId;

    const current = repo.create<Party>({
      ...party,
      id: partyId,
      timelineChunkRefs: [
        { chunkId: recent.documentId, createdAt: new Date() },
        ...(hasMore ? [{ chunkId: older, createdAt: new Date(0) }] : []),
      ],
    });

    await act(async () =>
      root.render(
        <RepoContext value={repo}>
          <I18nProvider i18n={initializeI18n("en")}>
            <PwaUIProvider>
              <Suspense fallback={null}>
                <ExpenseHistory party={current.doc()} expense={expense} />
              </Suspense>
            </PwaUIProvider>
          </I18nProvider>
        </RepoContext>,
      ),
    );
    expect(container.textContent).toContain("Created");
    expect(container.textContent).toContain("Sofia");
    expect(container.querySelector("button")?.lastElementChild?.textContent).toBe(
      hasMore ? "1+" : "1",
    );
  },
);

test("the party timeline advances one page per intersection through pages without matches", async ({
  onTestFinished,
}) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let intersect: (() => void) | undefined;

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private notify: (entries: { isIntersecting: boolean }[]) => void) {}

      observe() {
        intersect = () => this.notify([{ isIntersecting: true }]);
      }

      disconnect() {
        intersect = undefined;
      }
    },
  );

  const repo = new Repo({ network: [] });
  const container = document.createElement("div");
  const root = createRoot(container);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    await repo.shutdown();
    vi.unstubAllGlobals();
  });

  const id = repo.create({}).documentId;

  const pages = [
    [update({ paidBy })],
    [update({ shares })],
    [timelineEntry({ type: "participant.joined", name: "Priya", participantId: "c" })],
  ];

  const current = repo.create<Party>({
    ...party,
    id,
    timelineChunkRefs: pages.map((entries) => ({
      chunkId: repo.create(timelineChunk(id, id, entries)).documentId,
      createdAt: new Date(),
    })),
  });

  function People() {
    const { rows, hasMore, scroller, end } = usePartyTimeline(current.doc());

    return (
      <div ref={scroller}>
        {filterTimeline(rows, "people").length}
        {hasMore && <div ref={end} />}
      </div>
    );
  }

  await act(async () =>
    root.render(
      <RepoContext value={repo}>
        <Suspense fallback={null}>
          <People />
        </Suspense>
      </RepoContext>,
    ),
  );
  expect(container.textContent).toBe("0");
  const first = intersect;
  expect(first).toBeDefined();
  await act(async () => {
    first?.();
    first?.();
  });
  expect(container.textContent).toBe("0");
  expect(intersect).toBeDefined();
  await act(async () => intersect?.());
  expect(container.textContent).toBe("1");
  expect(intersect).toBeUndefined();
});
