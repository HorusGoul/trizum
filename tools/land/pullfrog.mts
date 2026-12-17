import type { Comment } from "./queue.mts";

export type Review = Comment & { commitSha?: string | null };

// T3 can omit the review commit. Pullfrog embeds the reviewed head in its
// metadata, separately from the prior review and any example commit links.
function reviewedHead(review: Review, supplied?: string) {
  const metadata = review.body.match(
    /<!--\s*Pullfrog review metadata\. These findings were written against ([a-f0-9]{7,40});([\s\S]*?)-->/i,
  );

  const head = metadata?.[2].match(/^- Head: .+ \(([a-f0-9]{7,40})\)\s*$/im)?.[1];

  const refs = [review.commitSha, supplied, metadata?.[1], head].filter(
    (ref): ref is string => ref != null,
  );

  // Count a short prefix only once, even if a later read has the full SHA.
  // Conflicting evidence cannot spend an advisory round.
  const longest = refs.toSorted((a, b) => b.length - a.length)[0]?.toLowerCase();

  if (
    !longest ||
    (metadata && !head) ||
    !refs.every((ref) => /^[a-f0-9]{7,40}$/i.test(ref) && longest.startsWith(ref.toLowerCase()))
  )
    return;

  return longest.slice(0, 7);
}

function optionalSummary(review: Review) {
  if (review.reviewState?.toUpperCase() !== "COMMENTED" || review.editedAt) return false;

  // A blocking review may also include a Non-blocking section. Require an
  // explicit overall verdict and reject mixed or unrecognized sections.
  const body = review.body.trim();

  if (
    /\[!(?:IMPORTANT|CAUTION|WARNING)\]|\bP[01]\b|^#{1,6} (?!Non-blocking\s*$)/im.test(body) ||
    /(?<!non-|no )\bblock(?:ing|ers?)\b(?=[:*]| (?:issues?|findings?|bugs?)\b)/i.test(body) ||
    /\b(?:must[- ]fix|do not merge|changes requested|critical|data loss|correctness risk)\b/i.test(
      body,
    )
  )
    return false;

  return (
    body.startsWith("> ✅ No new issues found.") ||
    (body.startsWith("> ℹ️ No blocking issues") && /^### Non-blocking\s*$/m.test(body))
  );
}

export function inspectPullfrog(comments: Review[], commits?: Record<string, string>) {
  const firstSeen = new Map<string, number>();
  const unverified: string[] = [];
  const optional = new Map<Review, string>();

  for (const review of comments) {
    if (
      review.kind !== "review" ||
      (review.author !== "pullfrog" && review.author !== "pullfrog[bot]")
    )
      continue;

    const head = reviewedHead(review, commits?.[review.id]);
    const time = Date.parse(review.createdAt);

    if (
      !head ||
      !Number.isFinite(time) ||
      !["COMMENTED", "CHANGES_REQUESTED", "APPROVED"].includes(
        review.reviewState?.toUpperCase() ?? "",
      )
    ) {
      unverified.push(review.id);
      continue;
    }

    firstSeen.set(head, Math.min(time, firstSeen.get(head) ?? Infinity));

    if (optionalSummary(review)) optional.set(review, head);
  }

  // Review pages can arrive out of order. Never defer a tie for second place.
  const second = [...firstSeen.values()].sort((a, b) => a - b)[1] ?? Infinity;
  const deferred: string[] = [];
  const fingerprints = new Map<Review, string | null>();

  for (const [review, head] of optional) {
    if ((firstSeen.get(head) ?? 0) > second) {
      deferred.push(review.id);
      fingerprints.set(review, null);
      continue;
    }

    // Reruns can change the GitHub ID and links without changing feedback.
    const [content] = review.body.split("<!-- PULLFROG_DIVIDER_DO_NOT_REMOVE_PLZ -->");
    fingerprints.set(review, JSON.stringify(["pullfrog", head, content]));
  }

  return { summary: { rounds: firstSeen.size, deferred, unverified }, fingerprints };
}
