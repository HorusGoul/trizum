/// <reference lib="es2023" />
/// <reference types="node" />

import { readFileSync } from "node:fs";

export type Comment = {
  kind: string;
  author: string | null;
  id: string;
  createdAt: string;
  editedAt?: string | null;
  reviewState?: string | null;
  body: string;
};

// The subset of pull_request_read(include: ["comments", "checks"]) used here.
export type Snapshot = {
  url: string;
  state: "open" | "closed" | "merged";
  headSha: string | null;
  checks: { incomplete?: boolean | null };
  checkRuns?:
    | {
        name: string;
        status: string;
        url?: string | null;
        placeholder?: boolean | null;
        required?: boolean | null;
      }[]
    | null;
  conversation?: {
    comments?: Comment[] | null;
    truncated: boolean;
    nextCursor: string | null;
  } | null;
};

type Observation = { id: string; commandAt?: string; stale?: boolean };

type Receipt = {
  url: string;
  headSha: string | null;
  request: string | null;
  requestCreatedAt?: string;
  report?: string;
  history?: Observation[];
  // Older receipts kept only the IDs behind a pending command.
  earlier?: string[];
  invalidated?: string[];
  state: "unknown" | "none" | "pending" | "queued" | "failed" | "cancelled" | "merged" | "closed";
  revalidationRequested?: boolean;
  evidence?: string;
};

type Payload = {
  version: number;
  state: string;
  queued_at?: string | null;
  dequeue_reason?: { code?: string; checks?: string[] };
};

const command = "@mergifyio queue";
const ignored = "Command `queue` ignored because it is already running from a previous command.";

const invitation =
  "- [ ] Queue this pull request once it meets the queue conditions <!-- mergify:queue-control:queue -->";

function isMergify(comment: Comment) {
  return comment.author === "mergify" || comment.author === "mergify[bot]";
}

export function isQueueActivity(comment: Comment) {
  return (
    comment.kind === "issue-comment" && (isMergify(comment) || comment.body.trim() === command)
  );
}

function report(body: string) {
  const match = body.match(/-\*- Mergify Payload -\*-\s*(.*?)\s*-\*- Mergify Payload End -\*-/s);

  if (!match) return;

  try {
    const payload: Payload = JSON.parse(match[1]);

    if (payload.version !== 1) return;

    // Mergify can already be in the queue while waiting for a batch.
    if (payload.state === "checking") {
      const timestamp = payload.queued_at;

      const iso =
        /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

      if (!timestamp?.match(iso)) return;

      // Date.parse normalizes impossible dates such as February 31.
      const day = timestamp.slice(0, 10);

      if (!Number.isFinite(Date.parse(timestamp)) || !new Date(day).toISOString().startsWith(day))
        return;
    }

    return payload;
  } catch {
    // An unreadable report must keep the request on hold.
  }
}

function failureEvidence(pr: Snapshot, body: string, reason: Payload["dequeue_reason"]) {
  // A split batch can also contain successful candidates and unrelated links.
  const timeline = body.match(/<!-- mergify:report (.*?) -->/s)?.[1];
  let draft: string | undefined;
  let job: string | undefined;

  if (timeline) {
    try {
      const details: { timeline: { status: string; detail?: string; title: string }[] } =
        JSON.parse(timeline);

      for (const step of details.timeline) {
        if (step.status !== "failed") continue;
        draft = step.detail?.match(/\bdraft #(\d+)/)?.[1] ?? draft;
        job = step.title.match(
          /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+\/job\/\d+/,
        )?.[0];

        if (job) break;
      }
    } catch {
      // Older reports may have only the dequeue reason.
    }
  }

  const repo = pr.url.split("/pull/")[0];

  return [
    reason?.code,
    reason?.checks?.join(", "),
    draft && `${repo}/pull/${draft}`,
    job?.startsWith(`${repo}/`) && job,
  ]
    .filter(Boolean)
    .join(" · ");
}

function restoreHistory(previous?: Receipt) {
  const history = new Map<string, Observation>();

  if (!previous) return history;

  if (previous.history) {
    for (const item of previous.history) history.set(item.id, { ...item });
  } else {
    for (const id of previous.earlier ?? []) history.set(id, { id });

    if (previous.request) history.set(previous.request, { id: previous.request });

    if (previous.report && previous.report !== previous.request) {
      history.set(previous.report, { id: previous.report, commandAt: previous.requestCreatedAt });
    }

    for (const id of previous.invalidated ?? [])
      history.set(id, { ...history.get(id), id, stale: true });
  }

  if (previous.revalidationRequested) {
    for (const item of history.values()) {
      if (item.id === previous.request || item.id === previous.report) item.stale = true;
    }
  }

  return history;
}

function observe(pr: Snapshot, previous?: Receipt) {
  const history = restoreHistory(previous);

  const partial = pr.conversation?.truncated !== false || pr.conversation.nextCursor !== null;

  // Mergify edits old reports, even after a replacement request. Preserve the
  // original order and pair an ignored command with its immediate bot reply.
  const events: Comment[] = [];
  let hasInvitation = false;
  let previousIgnored = false;
  let ambiguous = false;

  for (const comment of (pr.conversation?.comments ?? []).toSorted(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  )) {
    if (!isQueueActivity(comment)) continue;

    if (comment.body.trim() === command) {
      events.push(comment);
    } else {
      if (comment.body.trimEnd().endsWith(invitation)) {
        hasInvitation = true;
      } else if (comment.body.includes(ignored)) {
        // A missing page can hide the actual command this reply belongs to.
        if (partial) continue;

        if (events.length < 2 || events.at(-1)?.body.trim() !== command) {
          ambiguous = true;
          continue;
        }

        const duplicate = events.pop();

        if (duplicate) {
          if (duplicate.id === previous?.request) previousIgnored = true;

          if (!history.get(duplicate.id)?.stale) history.delete(duplicate.id);
        }
      } else if (/mergify payload|queue/i.test(comment.body)) {
        events.push(comment);
      }
    }
  }

  // Learn from every visible attempt, even if a later command hides it or
  // checks are missing. A deleted command cannot loosen a known time bound.
  let request: Comment | undefined;

  for (const event of events) {
    const item = history.get(event.id) ?? { id: event.id };

    if (event.body.trim() === command) {
      request = event;
    } else if (request) {
      if (!item.commandAt || Date.parse(request.createdAt) > Date.parse(item.commandAt)) {
        item.commandAt = request.createdAt;
      }

      if (history.get(request.id)?.stale) item.stale = true;
    }

    history.set(event.id, item);
  }

  // Include attempts first seen on the page that revealed the push.
  if (previous && previous.headSha !== pr.headSha) {
    for (const item of history.values()) item.stale = true;
  }

  return {
    history,
    request,
    last: events.at(-1),
    hasInvitation,
    previousIgnored,
    incomplete: partial || ambiguous,
  };
}

function queueState(pr: Snapshot, previous?: Receipt): Receipt {
  const base = { url: pr.url, headSha: pr.headSha, request: null };

  if (pr.state === "merged" || pr.state === "closed") return { ...base, state: pr.state };

  const observed = observe(pr, previous);
  const { history, last, hasInvitation, previousIgnored } = observed;
  const snapshot = { ...base, history: [...history.values()] };

  // Incomplete snapshots cannot confirm a handoff, but still advance the
  // latest known request so a later page cannot silently roll it back.
  const incomplete =
    pr.state !== "open" ||
    !pr.headSha ||
    !pr.conversation?.comments ||
    observed.incomplete ||
    !pr.checkRuns ||
    pr.checks.incomplete ||
    pr.checkRuns.some((check) => check.placeholder);

  const checks = (pr.checkRuns ?? []).filter((run) => run.name === "Mergify Merge Queue");

  if (!last) {
    const idle =
      checks.length === 0 || (hasInvitation && checks.every((check) => check.status === "neutral"));

    return { ...snapshot, state: !incomplete && idle ? "none" : "unknown" };
  }

  const request = observed.request ?? last;

  // A report-only page uses the report as its request. Seeing its command
  // again restores the same attempt, even though the command predates it.
  if (previous?.request && previous.request !== request.id) {
    const sameReport =
      previous.request === last.id &&
      previous.report === last.id &&
      history.get(last.id)?.commandAt === request.createdAt;

    const newer = Date.parse(request.createdAt) > Date.parse(previous.requestCreatedAt ?? "");

    if (!sameReport && !previousIgnored && !newer) return { ...snapshot, state: "unknown" };

    // Neither an older fallback nor a report alone proves a new request
    // after a push. Wait for a distinct, newer command.
    if (previous.revalidationRequested && (!observed.request || !newer)) {
      return { ...snapshot, state: "unknown" };
    }
  }

  const current = {
    ...snapshot,
    request: request.id,
    requestCreatedAt: request.createdAt,
    report: last.body.trim() === command ? undefined : last.id,
  };

  if (incomplete) return { ...current, state: "unknown" };

  if (last.body.trim() === command) return { ...current, state: "pending" };

  const commandAt = history.get(last.id)?.commandAt;
  const payload = report(last.body);

  if (payload?.state === "dequeued") {
    return {
      ...current,
      state: "failed",
      evidence: failureEvidence(pr, last.body, payload.dequeue_reason),
    };
  }

  if (/queue (?:command cancelled|request has been cancelled)/i.test(last.body)) {
    return {
      ...current,
      state: "cancelled",
      evidence: last.body.includes("new commits were pushed") ? "New commits pushed" : last.id,
    };
  }

  if (
    payload?.state === "checking" &&
    !payload.dequeue_reason &&
    payload.queued_at &&
    (commandAt === undefined || Date.parse(payload.queued_at) >= Date.parse(commandAt)) &&
    checks.length > 0 &&
    checks.every((check) => check.status === "pending")
  ) {
    return { ...current, state: "queued" };
  }

  if (
    (payload?.state === "pending" || payload?.state === "queued") &&
    checks.every((check) => check.status === "pending")
  ) {
    return { ...current, state: payload.state };
  }

  return { ...current, state: "unknown" };
}

export function inspectQueue(pr: Snapshot, previous?: Receipt) {
  const samePR = previous?.url === pr.url;
  const receipt = queueState(pr, samePR ? previous : undefined);

  // A deleted comment or incomplete read cannot establish that a request ended.
  if (samePR && previous.request && pr.state === "open" && !receipt.request) {
    receipt.request = previous.request;
    receipt.requestCreatedAt = previous.requestCreatedAt;
    receipt.report = previous.report;
    receipt.state = "unknown";
  }

  const headChanged = samePR && previous.headSha !== pr.headSha;
  const sameRequest = samePR && previous.request === receipt.request;

  const requestChanged =
    !sameRequest || previous.state !== receipt.state || previous.evidence !== receipt.evidence;

  const changed = headChanged || requestChanged;

  if (
    !headChanged &&
    receipt.history?.some(
      (item) => item.stale && (item.id === receipt.request || item.id === receipt.report),
    )
  ) {
    receipt.revalidationRequested = true;
  }

  let next: string | undefined;

  if (changed && pr.state === "open") {
    if (receipt.state === "unknown") {
      // Remember the push even if the first page cannot identify the current report.
      if (headChanged && receipt.request) receipt.revalidationRequested = true;
      next = "Reconcile the current Mergify response with GitHub before proceeding.";
    } else if (receipt.state === "failed" && requestChanged) {
      next = "Investigate the dequeue reason and resolve the blocker before any retry.";
    } else if ((receipt.state === "cancelled" || headChanged) && !receipt.revalidationRequested) {
      receipt.revalidationRequested = true;
      next =
        "Revalidate checks and reviews on the current head before considering another request.";
    }
  }

  return { receipt, changed, next };
}

if (import.meta.main) {
  const input: { pr: Snapshot; previous?: Receipt } = JSON.parse(readFileSync(0, "utf8"));
  process.stdout.write(JSON.stringify(inspectQueue(input.pr, input.previous)) + "\n");
}
