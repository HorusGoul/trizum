/// <reference types="node" />

import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify, stripVTControlCharacters } from "node:util";
import { informationalChecks } from "./checks.mts";

type PullRequest = {
  number: number;
  url: string;
  state: string;
  headRefOid: string;
  mergeable: string;
  mergeStateStatus: string;
};

type Check = {
  name: string;
  app?: { slug: string } | null;
  status: string;
  conclusion?: string | null;
  completed_at?: string | null;
  started_at?: string | null;
  run_started_at?: string | null;
  created_at?: string;
};

type Author = { login: string; type?: string };

type Comment = {
  id: number;
  user: Author | null;
  body: string | null;
  created_at: string;
  updated_at?: string;
  in_reply_to_id?: number;
};

type Rule = {
  type: string;
  parameters?: { required_status_checks?: { context: string }[] };
};

type Review = {
  user: Author | null;
  state: string;
  body?: string | null;
  submitted_at?: string;
  created_at?: string;
};

type Result = { code: 0 | 2 | 3 | 4 | 5; message: string };

type Run = (args: string[]) => Promise<string>;

type Wait = (ms: number) => Promise<void>;

const pollMs = 10_000;

const deploymentMarkers = [
  "<!-- trizum-pwa-preview -->",
  "<!-- trizum-ios-testflight -->",
  "<!-- trizum-android-internal-testing-artifacts -->",
];

function informationalNotice(body: string, head: string) {
  if (deploymentMarkers.some((marker) => body.startsWith(marker))) return true;

  // The comparison itself failed. The check result decides whether that blocks.
  // A report for another head, or one that could not be published, stays feedback.
  if (
    body.startsWith(
      `<!-- trizum-visual-regression -->\n### Visual regression report\n\nCommit: \`${head}\` · `,
    ) &&
    /^[^\n]*\n\n\*\*[1-9]\d* failed comparison\(s\)\*\* · \d+\/[1-9]\d* passed\.\n\n/.test(
      body.slice(body.indexOf("Commit: ")),
    )
  )
    return true;

  // The visual publisher reuses one marker for passes, failures and cancellations.
  return (
    body.startsWith("<!-- trizum-visual-regression -->") &&
    /\n\*\*All [1-9]\d* visual comparisons passed\.\*\* Previous failure images have been cleared\.$/.test(
      body,
    )
  );
}

const codex = new Set([
  "chatgpt-codex-connector[bot]",
  "github-actions[bot]",
  "codex-gc-app[bot]",
  "app/codex-gc-app",
]);

function reviewers(value = "") {
  const names = value
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);

  return new Set(names.length ? names : ["HorusGoul"]);
}

function timestamp(value?: string | null) {
  if (!value) return -Infinity;
  const time = Date.parse(value);

  if (!Number.isFinite(time)) throw new Error("Invalid GitHub timestamp");

  return time;
}

function latestBy<T>(items: T[], key: (item: T) => string, time: (item: T) => number) {
  const latest = new Map<string, T>();

  for (const item of items) {
    const name = key(item);
    const previous = latest.get(name);

    if (!previous || time(item) > time(previous)) latest.set(name, item);
  }

  return latest.values();
}

function checkStatus(runs: Check[], required: Set<string>) {
  // A previous queue attempt isn't prerequisite CI. Only Mergify owns this exception.
  const checks = runs.filter(
    (run) => run.name !== "Mergify Merge Queue" || run.app?.slug !== "mergify",
  );

  const latest = latestBy(
    checks,
    (check) => check.name,
    (check) =>
      timestamp(check.completed_at ?? check.started_at ?? check.run_started_at ?? check.created_at),
  );

  const failures: string[] = [];
  const informational: string[] = [];
  let pending = false;

  for (const check of latest) {
    if (check.status !== "completed") pending = true;
    else if (!["success", "neutral", "skipped"].includes(check.conclusion ?? "")) {
      const optional =
        informationalChecks.has(check.name) &&
        check.conclusion === "failure" &&
        !required.has(check.name) &&
        check.app?.slug === "github-actions";

      const list = optional ? informational : failures;
      list.push(`${check.name}: ${check.conclusion ?? "missing conclusion"}`);
    }
  }

  return { failures, informational, pending, missing: checks.length === 0 };
}

function commentTime(comment: Comment) {
  return timestamp(comment.updated_at ?? comment.created_at);
}

function reviewTime(review: Review) {
  return timestamp(review.submitted_at ?? review.created_at);
}

function feedback(
  issues: Comment[],
  inline: Comment[],
  reviews: Review[],
  allowed: Set<string>,
  head: string,
) {
  function human(user: Author | null) {
    return (
      user &&
      allowed.has(user.login) &&
      user.type !== "Bot" &&
      !user.login.endsWith("[bot]") &&
      !codex.has(user.login)
    );
  }

  let requested = -Infinity;
  let acknowledged = -Infinity;

  for (const comment of issues) {
    const body = comment.body?.trim() ?? "";

    if (human(comment.user) && body.includes("@codex review")) {
      requested = Math.max(requested, commentTime(comment));
    }

    if (body.startsWith("[codex]")) acknowledged = Math.max(acknowledged, commentTime(comment));
  }

  const replies = new Map<number, number>();

  for (const comment of inline) {
    if (!comment.body?.trim().startsWith("[codex]")) continue;
    const root = comment.in_reply_to_id ?? comment.id;
    replies.set(root, Math.max(replies.get(root) ?? -Infinity, commentTime(comment)));
  }

  const unresolved = "Address review feedback before merge.";

  for (const comment of issues) {
    const body = comment.body?.trim() ?? "";
    const time = commentTime(comment);

    if (acknowledged !== -Infinity && time <= acknowledged) continue;

    if (body.startsWith("## Codex Review")) return unresolved;

    if (body === "@mergifyio queue") continue;

    if (comment.user?.login === "github-actions[bot]" && informationalNotice(body, head)) continue;

    if (human(comment.user) && !body.startsWith("[codex]") && !body.includes("@codex review")) {
      return unresolved;
    }

    if (codex.has(comment.user?.login ?? "") && time > requested && body) {
      return `${unresolved}\n${body}`;
    }
  }

  for (const comment of inline) {
    const time = commentTime(comment);
    const reply = replies.get(comment.in_reply_to_id ?? comment.id);

    if (reply !== undefined && reply > time) continue;
    const body = comment.body?.trim() ?? "";

    if (human(comment.user) && !body.startsWith("[codex]")) return unresolved;

    if (codex.has(comment.user?.login ?? "") && time > requested && body) {
      return `${unresolved}\n${body}`;
    }
  }

  for (const review of latestBy(reviews, (item) => item.user?.login ?? "", reviewTime)) {
    const login = review.user?.login;

    if (!login || reviewTime(review) === -Infinity) continue;

    if (codex.has(login)) {
      if (reviewTime(review) > requested && review.state === "CHANGES_REQUESTED") return unresolved;
      continue;
    }

    const body = review.body?.trim() ?? "";

    if (
      !allowed.has(login) ||
      body.startsWith("[codex]") ||
      review.state === "APPROVED" ||
      review.state === "DISMISSED"
    ) {
      continue;
    }

    if (body || (review.state && review.state !== "COMMENTED")) return unresolved;
  }
}

const execute = promisify(execFile);

async function runGh(args: string[]) {
  const { stdout } = await execute("gh", args, { maxBuffer: 32 * 1024 * 1024 });

  return stdout;
}

function github(run: Run, wait: Wait) {
  async function read<T>(...args: string[]): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return JSON.parse(await run(args));
      } catch (error) {
        if (
          attempt >= 4 ||
          !(error instanceof Error) ||
          !/HTTP 429|rate limit/i.test(error.message)
        ) {
          throw error;
        }

        await wait(Math.round(2000 * 2 ** attempt * (1 + Math.random())));
      }
    }
  }

  function pages<T>(path: string) {
    return read<T[]>(
      "api",
      "--method",
      "GET",
      "--paginate",
      "--slurp",
      `repos/{owner}/{repo}/${path}?per_page=100`,
    );
  }

  return {
    async pr() {
      const pr = await read<PullRequest>(
        "pr",
        "view",
        "--json",
        "number,url,state,headRefOid,mergeable,mergeStateStatus",
      );

      if (!Number.isSafeInteger(pr.number) || !pr.headRefOid || !pr.url || !pr.mergeable) {
        throw new Error("Incomplete PR response");
      }

      if (pr.state !== "OPEN") throw new Error("Expected an open pull request");

      return pr;
    },
    /** Mergify also enforces the checks GitHub's rules require on main. */
    async required() {
      const rules = await pages<Rule[]>("rules/branches/main");

      return new Set(
        rules
          .flat()
          .flatMap((rule) => rule.parameters?.required_status_checks ?? [])
          .map((check) => check.context),
      );
    },
    async snapshot(pr: PullRequest) {
      const [checks, issues, inline, reviews] = await Promise.all([
        pages<{ check_runs: Check[]; total_count: number }>(`commits/${pr.headRefOid}/check-runs`),
        pages<Comment[]>(`issues/${pr.number}/comments`),
        pages<Comment[]>(`pulls/${pr.number}/comments`),
        pages<Review[]>(`pulls/${pr.number}/reviews`),
      ]);

      const runs = checks.flatMap((page) => page.check_runs);

      if (!checks.length || runs.length !== checks[0].total_count) {
        throw new Error("Incomplete check runs");
      }

      for (const pages of [issues, inline, reviews]) {
        if (!pages.length || !pages.every(Array.isArray)) throw new Error("Incomplete review data");
      }

      return { runs, issues: issues.flat(), inline: inline.flat(), reviews: reviews.flat() };
    },
  };
}

function conflicting(pr: PullRequest) {
  return pr.mergeable === "CONFLICTING" || pr.mergeStateStatus === "DIRTY";
}

export async function watch(
  run: Run = runGh,
  wait: Wait = sleep,
  reviewerLogins = process.env.SYMPHONY_REVIEWER_LOGINS,
): Promise<Result> {
  const api = github(run, wait);
  const allowed = reviewers(reviewerLogins);
  const pr = await api.pr();

  const conflict: Result = {
    code: 5,
    message: "Resolve merge conflicts and validate the new head.",
  };

  if (conflicting(pr)) return conflict;
  let missingMs = 0;

  for (;;) {
    const { runs, issues, inline, reviews } = await api.snapshot(pr);

    const required = runs.some(
      (run) => informationalChecks.has(run.name) && run.conclusion === "failure",
    )
      ? await api.required()
      : new Set<string>();

    // Re-read after the paginated requests so a push during a green poll wins.
    const current = await api.pr();

    if (conflicting(current)) return conflict;

    if (current.url !== pr.url || current.headRefOid !== pr.headRefOid) {
      return { code: 4, message: "PR head changed. Recheck CI and reviews on the new head." };
    }

    const message = feedback(issues, inline, reviews, allowed, pr.headRefOid);

    if (message) return { code: 2, message };

    const { failures, informational, pending, missing } = checkStatus(runs, required);

    if (failures.length) return { code: 3, message: `Checks failed\n${failures.join("\n")}` };

    if (!missing) missingMs = 0;

    if (missingMs >= 120_000) {
      return { code: 3, message: "No checks detected after 120s. Inspect CI." };
    }

    if (!missing && !pending && current.mergeable === "MERGEABLE") {
      const passed = `Checks passed for ${pr.url} at ${pr.headRefOid}.`;

      return {
        code: 0,
        message: informational.length
          ? `${passed}\nFailed without blocking the queue. Read the log or report and mention it:\n${informational.join("\n")}`
          : passed,
      };
    }

    await wait(pollMs);

    if (missing) missingMs += pollMs;
  }
}

function terminal(text: string) {
  return stripVTControlCharacters(text).replace(/[^\P{Cc}\n\t]/gu, "");
}

if (import.meta.main) {
  process.stdout.write("Waiting for checks and review feedback…\n");

  try {
    const result = await watch();
    process.stdout.write(terminal(result.message) + "\n");
    process.exitCode = result.code;
  } catch (error) {
    process.stderr.write(terminal(String(error)) + "\n");
    process.exitCode = 1;
  }
}
