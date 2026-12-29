import { useRepo } from "#src/lib/automerge/useRepo.ts";
import {
  multipleDocumentCache,
  useMultipleSuspenseDocument,
} from "#src/lib/automerge/suspense-hooks.ts";
import { coalesceTimeline, timelineRefs, type PartyTimelineChunk } from "#src/models/timeline.ts";
import type { Party } from "#src/models/party.ts";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";

export function useTimeline(party: Party, expenseId?: string) {
  const repo = useRepo();
  const [pages, setPages] = useState(1);
  const [isReading, setIsReading] = useState(false);
  const [isSwitching, startTransition] = useTransition();
  const isLoadingMore = isReading || isSwitching;
  const refs = timelineRefs(party);
  const visible = refs.slice(0, pages);
  const chunks = useMultipleSuspenseDocument<PartyTimelineChunk>(visible.map((ref) => ref.chunkId));

  const loadMore = useCallback(async () => {
    if (isLoadingMore) return;

    const ids = timelineRefs(party)
      .slice(0, pages + 1)
      .map((ref) => ref.chunkId);

    // An async transition here would also hold up the stack's next screen.
    setIsReading(true);

    try {
      await multipleDocumentCache.readAsync(repo, ids);
      startTransition(() => setPages(pages + 1));
    } catch (error) {
      startTransition(() => {
        throw error;
      });
    } finally {
      setIsReading(false);
    }
  }, [isLoadingMore, pages, party, repo]);

  const entries = chunks
    .flatMap(({ doc }) =>
      doc?.type === "timelineChunk" && doc.partyId === party.id ? doc.entries : [],
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime());

  // Collapse before filtering so a different action always breaks a run of saves.
  const rows = coalesceTimeline(entries).filter(
    (row) => !expenseId || ("expenseId" in row && row.expenseId === expenseId),
  );

  return {
    rows,
    hasMore: visible.length < refs.length,
    isLoadingMore,
    loadMore,
  };
}

export function usePartyTimeline(party: Party) {
  const { rows, hasMore, isLoadingMore, loadMore } = useTimeline(party);
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // Observe again after each page, even when the filter left the end in view.
  useEffect(() => {
    if (!hasMore || isLoadingMore || !end.current) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;

        observer.disconnect();
        void loadMore();
      },
      { root: scroller.current, rootMargin: "0px 0px 240px" },
    );

    observer.observe(end.current);

    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, loadMore]);

  return { rows, hasMore, isLoadingMore, scroller, end };
}
