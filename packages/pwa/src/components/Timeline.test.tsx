// @vitest-environment jsdom
import { I18nProvider } from "@lingui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { initializeI18n } from "#src/lib/i18n.ts";
import type { Party } from "#src/models/party.ts";
import type { TimelineRow } from "#src/models/timeline.ts";
import type { DocumentId } from "@automerge/automerge-repo/slim";
import { TimelineRail } from "./Timeline.tsx";

test.each(["en", "es"] as const)(
  "renders a collaborative edit and a read-only join in %s",
  (locale) => {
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
