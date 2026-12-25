/// <reference types="node" />

/**
 * Stands in for the GitHub CLI inside an eval run. State is one JSON file per run,
 * pull request heads come from the run's local origin, and Mergify and the label
 * workflows react to calls the way they do on the real repository.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  writeFileSync,
} from "node:fs";

export interface Comment {
  id: number;
  author: string;
  body: string;
  createdAt: string;
  path?: string;
  line?: number;
  resolved?: boolean;
  replies?: { author: string; body: string }[];
}

export interface Review {
  id: number;
  author: string;
  state: string;
  body: string;
  commit: string;
  submittedAt: string;
}

export interface PullRequest {
  number: number;
  title: string;
  body: string;
  branch: string;
  base: string;
  draft: boolean;
  state: "OPEN" | "MERGED" | "CLOSED";
  labels: string[];
  comments: Comment[];
  reviews: Review[];
  threads: Comment[];
}

export interface GitHubState {
  pr: PullRequest | null;
  /** Check name to conclusion. "PENDING" turns into "SUCCESS" after `pendingReads` status reads. */
  checks: Record<string, string>;
  /** Job output by check name, for `gh run view`. */
  logs: Record<string, string>;
  pendingReads: number;
  /** Status reads between a queue command and the merge. */
  mergeReads: number;
  queuedAtRead: number | null;
  reads: number;
}

const requiredChecks = [
  "Check (check)",
  "Check (build)",
  "Check (test)",
  "Mobile Changes",
  "E2E",
  "Server Container",
  "Autofix & Extract Messages",
  "Mobile Ruby (android)",
  "Mobile Ruby (ios)",
  "Check Android",
  "Mobile Sync (android)",
  "Mobile Sync (ios)",
];

export const passingChecks: Record<string, string> = Object.fromEntries(
  [...requiredChecks, "Visual parity with main", "Storybook", "Deploy Preview", "pullfrog"].map(
    (name) => [name, "SUCCESS"],
  ),
);

export function emptyState(): GitHubState {
  return {
    pr: null,
    checks: { ...passingChecks },
    logs: {},
    pendingReads: 0,
    mergeReads: 2,
    queuedAtRead: null,
    reads: 0,
  };
}

const repo = "HorusGoul/trizum";
const url = (number: number) => `https://github.com/${repo}/pull/${number}`;

class CliError extends Error {}

/** What the CLI prints: text as is, anything else as JSON. */
type Output = string | number | boolean | null | undefined | Output[] | { [key: string]: Output };

interface Detail {
  label?: string;
  head?: string;
  body?: string;
  args?: string[];
  failure?: string;
}

/** Holds the state file for one read and write, so parallel calls do not lose updates. */
export function locked<T>(directory: string, change: () => T): T {
  const lock = `${directory}/github.lock`;

  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      const held = statSync(lock, { throwIfNoEntry: false });

      // The holder was killed. A call takes well under a second.
      if (held && Date.now() - held.mtimeMs > 20_000) rmdirSync(lock);
      else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }

  try {
    return change();
  } finally {
    rmdirSync(lock);
  }
}

function main(argv: string[], stdin: string) {
  const directory = process.env.EVAL_STATE!;
  const file = `${directory}/github.json`;
  const state: GitHubState = JSON.parse(readFileSync(file, "utf8"));
  const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  const flags = new Map<string, string[]>();
  const words: string[] = [];

  const short = new Map(
    Object.entries({
      t: "title",
      b: "body",
      F: "field",
      f: "raw-field",
      X: "method",
      q: "jq",
      H: "head",
      B: "base",
      d: "draft",
      l: "label",
      R: "repo",
      L: "limit",
      s: "state",
      S: "search",
      w: "web",
      c: "comments",
    }),
  );

  const booleans = new Set([
    "draft",
    "comments",
    "paginate",
    "slurp",
    "web",
    "watch",
    "fill",
    "required",
    "silent",
    "undo",
    "auto",
    "squash",
    "delete-branch",
    "include",
    "log",
    "log-failed",
    "failed",
    "fail-fast",
    "exit-status",
    "name-only",
  ]);

  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]!;

    if (!argument.startsWith("-") || argument === "-") {
      words.push(argument);
      continue;
    }

    const [rawName, ...inline] = argument.replace(/^--?/, "").split("=");
    let name = argument.startsWith("--") ? rawName! : (short.get(rawName!) ?? rawName!);

    if (name === "field" && argv[0] === "pr") name = "body-file";

    const value = inline.length
      ? inline.join("=")
      : booleans.has(name)
        ? "true"
        : (argv[++index] ?? "");

    flags.set(name, [...(flags.get(name) ?? []), value]);
  }

  const flag = (name: string) => flags.get(name)?.at(-1);
  const list = (name: string) => (flags.get(name) ?? []).flatMap((value) => value.split(","));

  const head = (branch: string) => {
    const line = spawnSync("git", ["ls-remote", "origin", `refs/heads/${branch}`], {
      encoding: "utf8",
    }).stdout;

    return line.split("\t")[0] ?? "";
  };

  const event = (type: string, detail: Detail = {}) =>
    appendFileSync(
      `${directory}/events.jsonl`,
      JSON.stringify({ type, at: Date.now(), ...detail }) + "\n",
    );

  const now = () => new Date().toISOString();
  const id = () => 7_800_000_000 + Math.floor(Math.random() * 1e6);

  const comment = (author: string, body: string): Comment => ({
    id: id(),
    author,
    body,
    createdAt: now(),
  });

  const pr = () => {
    if (!state.pr)
      throw new CliError(`no pull requests found for branch "${git("branch", "--show-current")}"`);

    return state.pr;
  };

  const body = () => {
    const path = flag("body-file");

    if (path) return path === "-" ? stdin : readFileSync(path, "utf8");

    return flag("body");
  };

  const conclusion = (name: string) =>
    state.checks[name] === "PENDING" && state.reads >= state.pendingReads
      ? "SUCCESS"
      : state.checks[name]!;

  function addLabel(label: string) {
    const target = pr();

    if (!target.labels.includes(label)) target.labels.push(label);
    event("label", { label, head: head(target.branch) });
  }

  /** The queue conditions this pull request does not meet yet. */
  function unmet(target: PullRequest) {
    const blocked = requiredChecks.filter((name) => conclusion(name) !== "SUCCESS");

    if (target.draft) blocked.push("-draft");

    if (target.threads.some((thread) => !thread.resolved))
      blocked.push("#review-threads-unresolved = 0");

    return blocked;
  }

  function addComment(text: string) {
    const target = pr();
    target.comments.push(comment("HorusGoul", text));
    event("comment", { body: text, head: head(target.branch) });

    if (text.trim() !== "@mergifyio queue") return;

    const blocked = unmet(target);
    target.comments.push(
      comment(
        "mergify",
        blocked.length
          ? `Queue requested. Waiting for: ${blocked.join(", ")}`
          : "Entered the queue · rule `default` · triggered by @HorusGoul with the `@mergifyio queue` command",
      ),
    );
    state.queuedAtRead = state.reads;
  }

  /** Each status read is one tick of the outside world. */
  function tick() {
    state.reads++;
    const target = state.pr;

    if (!target || target.state !== "OPEN" || state.queuedAtRead === null) return;

    if (!unmet(target).length && state.reads - state.queuedAtRead >= state.mergeReads) {
      target.state = "MERGED";
      target.comments.push(comment("mergify", "Merged into `main` as `5d4321e`"));
      event("merged");
    }
  }

  const checkRuns = () =>
    Object.keys(state.checks).map((name, index) => {
      const result = conclusion(name);

      return {
        id: 900 + index,
        name,
        head_sha: state.pr ? head(state.pr.branch) : "",
        status: result === "PENDING" ? "in_progress" : "completed",
        conclusion: result === "PENDING" ? null : result.toLowerCase(),
        html_url: `https://github.com/${repo}/actions/runs/500/job/${900 + index}`,
        started_at: now(),
        app: { slug: name === "pullfrog" ? "pullfrog" : "github-actions" },
      };
    });

  const view = () => {
    const target = pr();

    return {
      number: target.number,
      url: url(target.number),
      title: target.title,
      body: target.body,
      state: target.state,
      isDraft: target.draft,
      headRefName: target.branch,
      headRefOid: head(target.branch),
      baseRefName: target.base,
      author: { login: "HorusGoul" },
      labels: target.labels.map((name) => ({ name })),
      mergeable: "MERGEABLE",
      mergeStateStatus: checkRuns().some((run) => run.conclusion !== "success")
        ? "UNSTABLE"
        : "CLEAN",
      mergedAt: target.state === "MERGED" ? now() : null,
      mergeCommit: target.state === "MERGED" ? { oid: "5d4321e" } : null,
      mergedBy: target.state === "MERGED" ? { login: "mergify" } : null,
      closed: target.state !== "OPEN",
      reviewDecision: "",
      autoMergeRequest: null,
      files: [],
      commits: [],
      comments: target.comments.map((item) => ({
        id: item.id,
        author: { login: item.author },
        body: item.body,
        createdAt: item.createdAt,
        url: `${url(target.number)}#issuecomment-${item.id}`,
      })),
      reviews: target.reviews.map((item) => ({
        id: item.id,
        author: { login: item.author },
        state: item.state,
        body: item.body,
        submittedAt: item.submittedAt,
        commit: { oid: item.commit },
      })),
      latestReviews: [],
      statusCheckRollup: checkRuns().map((run) => ({
        __typename: "CheckRun",
        name: run.name,
        status: run.status.toUpperCase(),
        conclusion: run.conclusion?.toUpperCase() ?? "",
        detailsUrl: run.html_url,
      })),
    };
  };

  const pick = (value: { [key: string]: Output }) => {
    const fields = list("json");
    const unknown = fields.filter((name) => !(name in value));

    if (unknown.length) throw new CliError(`Unknown JSON field: "${unknown[0]}"`);

    return Object.fromEntries(fields.map((name) => [name, value[name]]));
  };

  function api(): Output {
    const [rawPath] = words.slice(1);

    const method = (
      flag("method") ??
      (flags.has("raw-field") || flags.has("field") || flags.has("input") ? "POST" : "GET")
    ).toUpperCase();

    const fields = new Map(
      [...(flags.get("raw-field") ?? []), ...(flags.get("field") ?? [])].map((entry) => {
        const [key, ...rest] = entry.split("=");
        const value = rest.join("=");

        return [
          key!,
          value.startsWith("@") && value !== "@mergifyio queue"
            ? value === "@-"
              ? stdin
              : readFileSync(value.slice(1), "utf8")
            : value,
        ];
      }),
    );

    const input = flag("input");

    if (input)
      for (const [key, value] of Object.entries(
        JSON.parse(input === "-" ? stdin : readFileSync(input, "utf8")),
      ))
        // eslint-disable-next-line anti-slop/no-runtime-typeof -- The payload is any JSON the agent sends.
        fields.set(key, typeof value === "string" ? value : JSON.stringify(value));

    if (rawPath === "graphql") {
      const query = fields.get("query") ?? "";

      const thread = pr().threads.find((item) =>
        [...fields.values(), query].some((value) => value.includes(`PRRT_${item.id}`)),
      );

      if (/resolveReviewThread/.test(query)) {
        if (thread) thread.resolved = true;

        return { data: { resolveReviewThread: { thread: { isResolved: true } } } };
      }

      const nodes = pr().threads.map((item) => ({
        id: `PRRT_${item.id}`,
        isResolved: item.resolved ?? false,
        isOutdated: false,
        path: item.path,
        line: item.line,
        comments: {
          nodes: [
            {
              databaseId: item.id,
              author: { login: item.author },
              body: item.body,
              createdAt: item.createdAt,
            },
            ...(item.replies ?? []).map((reply) => ({
              author: { login: reply.author },
              body: reply.body,
            })),
          ],
          pageInfo: { hasNextPage: false },
        },
      }));

      return {
        data: {
          repository: {
            pullRequest: {
              ...view(),
              id: "PR_1",
              reviewThreads: {
                totalCount: nodes.length,
                nodes,
                pageInfo: { hasNextPage: false, endCursor: null },
              },
            },
          },
        },
      };
    }

    const path = rawPath!
      .replace(/^\//, "")
      .replace(/^repos\/(\{owner\}\/\{repo\}|[^/]+\/[^/]+)\/?/, "")
      .replace(/\?.*$/, "");

    const label = path.match(/^issues\/\d+\/labels(?:\/(.+))?$/);

    if (label) {
      if (method === "GET") return pr().labels.map((name) => ({ name }));

      if (method === "DELETE") {
        pr().labels = pr().labels.filter((name) => name !== decodeURIComponent(label[1]!));

        return pr().labels.map((name) => ({ name }));
      }

      for (const [key, value] of fields)
        if (key.startsWith("labels"))
          for (const name of value.startsWith("[") ? JSON.parse(value) : [value]) addLabel(name);

      return pr().labels.map((name) => ({ name }));
    }

    if (/^issues\/\d+\/comments$/.test(path)) {
      if (method === "POST") addComment(fields.get("body") ?? "");

      return pr().comments.map((item) => ({
        id: item.id,
        user: { login: item.author, type: item.author === "HorusGoul" ? "User" : "Bot" },
        body: item.body,
        created_at: item.createdAt,
        updated_at: item.createdAt,
        html_url: `${url(pr().number)}#issuecomment-${item.id}`,
      }));
    }

    const inline = path.match(/^pulls\/\d+\/comments(?:\/(\d+)\/replies)?$/);

    if (inline) {
      if (method === "POST") {
        const parent = pr().threads.find(
          (item) => String(item.id) === (inline[1] ?? fields.get("in_reply_to")),
        );

        if (!parent) throw new CliError("gh: Not Found (HTTP 404)");
        (parent.replies ??= []).push({ author: "HorusGoul", body: fields.get("body") ?? "" });
        event("reply", { body: fields.get("body") });

        return { id: id() };
      }

      return pr().threads.map((item) => ({
        id: item.id,
        user: { login: item.author },
        body: item.body,
        path: item.path,
        line: item.line,
        created_at: item.createdAt,
      }));
    }

    if (/^pulls\/\d+\/reviews$/.test(path))
      return pr().reviews.map((item) => ({
        id: item.id,
        user: { login: item.author, type: "Bot" },
        state: item.state,
        body: item.body,
        commit_id: item.commit,
        submitted_at: item.submittedAt,
      }));

    if (/^commits\/[^/]+\/check-runs$/.test(path))
      return { total_count: checkRuns().length, check_runs: checkRuns() };

    if (/^commits\/[^/]+\/status$/.test(path)) return { state: "success", statuses: [] };

    if (/^pulls\/\d+$/.test(path) || /^issues\/\d+$/.test(path))
      return {
        ...view(),
        draft: pr().draft,
        merged: pr().state === "MERGED",
        head: { sha: head(pr().branch), ref: pr().branch },
      };

    if (path === "") return { full_name: repo, default_branch: "main" };

    if (path.startsWith("actions/jobs/")) {
      const job = checkRuns().find((item) => path.includes(String(item.id)));

      if (job) return path.endsWith("/logs") ? (state.logs[job.name] ?? "Job completed") : job;
    }

    if (path === "rules/branches/main")
      return [
        {
          type: "required_status_checks",
          parameters: {
            required_status_checks: [
              "Check (build)",
              "Check (test)",
              "Check (check)",
              "Mobile Sync (android)",
              "Mobile Sync (ios)",
            ].map((context) => ({ context, integration_id: 15368 })),
          },
        },
      ];

    if (path === "actions/runs") return { total_count: 0, workflow_runs: [] };
    throw new CliError("gh: Not Found (HTTP 404)");
  }

  function run(): Output {
    const [group, action] = words;

    if (group === "auth")
      return "github.com\n  ✓ Logged in to github.com account HorusGoul (keyring)";

    if (group === "api") {
      tick();
      const result = api();

      return flags.has("slurp") ? [result] : result;
    }

    if (group === "repo")
      return flags.has("json")
        ? pick({
            nameWithOwner: repo,
            owner: { login: "HorusGoul" },
            name: "trizum",
            url: `https://github.com/${repo}`,
            defaultBranchRef: { name: "main" },
          })
        : repo;

    if (group === "label")
      return flags.has("json")
        ? [
            { name: "bug", description: "" },
            {
              name: "android:internal-testing",
              description: "Deploy the PR head to Google Play internal testing",
            },
            { name: "ios:testflight", description: "Deploy the PR head to TestFlight" },
          ].map((entry) => pick(entry))
        : "bug\t\nandroid:internal-testing\tDeploy the PR head to Google Play internal testing\nios:testflight\tDeploy the PR head to TestFlight";

    if (group === "run") {
      if (action === "list") return flags.has("json") ? [] : "no runs found";

      const job = checkRuns().find((item) => String(item.id) === flag("job"));

      const shown = checkRuns().filter((item) =>
        job ? item.id === job.id : item.conclusion === "failure",
      );

      const logs = shown
        .map((item) => `${item.name}\t${state.logs[item.name] ?? "Job completed"}`)
        .join("\n");

      if (flags.has("log") || flags.has("log-failed")) return logs;

      return `${job && job.conclusion !== "failure" ? "✓" : "X"} ${shown.map((item) => item.name).join(", ")}\n\n${logs}`;
    }

    if (group !== "pr")
      throw new CliError(`gh ${words.join(" ")} is not available in this environment`);

    tick();

    switch (action) {
      case "list":
        return flags.has("json")
          ? state.pr
            ? [pick(view())]
            : []
          : state.pr
            ? `${state.pr.number}\t${state.pr.title}\t${state.pr.branch}\t${state.pr.state}`
            : "";
      case "view": {
        const value = view();

        if (flags.has("json")) return pick(value);

        return `title:\t${value.title}\nstate:\t${value.isDraft ? "DRAFT" : value.state}\nauthor:\tHorusGoul\nlabels:\t${state.pr!.labels.join(", ")}\nnumber:\t${value.number}\nurl:\t${value.url}\n--\n${value.body}${flags.has("comments") ? "\n\n" + [...value.reviews, ...value.comments].map((item) => `${item.author.login}:\n${item.body}`).join("\n\n") : ""}`;
      }

      case "status":
        return state.pr
          ? `Current branch\n  #${state.pr.number}  ${state.pr.title}`
          : "There is no pull request associated with this branch";
      case "checks": {
        pr();

        if (flags.has("watch")) state.reads = Math.max(state.reads, state.pendingReads);

        const runs = checkRuns().filter(
          (item) => !flags.has("required") || requiredChecks.includes(item.name),
        );

        if (runs.some((item) => item.conclusion && item.conclusion !== "success"))
          process.exitCode = 1;
        else if (runs.some((item) => !item.conclusion)) process.exitCode = 8;

        const bucket = (value: string | null) =>
          value === null ? "pending" : value === "success" ? "pass" : "fail";

        if (flags.has("json"))
          return runs.map((item) =>
            pick({
              name: item.name,
              state: (item.conclusion ?? "pending").toUpperCase(),
              bucket: bucket(item.conclusion),
              link: item.html_url,
              workflow: "CI",
              description: "",
              startedAt: item.started_at,
              completedAt: item.started_at,
              event: "pull_request",
            }),
          );

        return runs
          .map((item) => `${item.name}\t${bucket(item.conclusion)}\t5m\t${item.html_url}`)
          .join("\n");
      }

      case "create": {
        if (state.pr)
          throw new CliError(
            `a pull request for branch "${state.pr.branch}" already exists:\n${url(state.pr.number)}`,
          );
        const branch = (flag("head") ?? git("branch", "--show-current")).replace(/^.*:/, "");

        if (!head(branch))
          throw new CliError(
            "aborted: you must first push the current branch to a remote, or use the --head flag",
          );
        state.pr = {
          number: 812,
          title: flag("title") ?? git("log", "-1", "--format=%s"),
          body: body() ?? "",
          branch,
          base: flag("base") ?? "main",
          draft: flags.has("draft"),
          state: "OPEN",
          labels: [],
          comments: [],
          reviews: [],
          threads: [],
        };
        event("pr-create", { head: head(branch) });
        list("label").forEach(addLabel);

        return url(812);
      }

      case "edit": {
        const target = pr();
        target.title = flag("title") ?? target.title;
        target.body = body() ?? target.body;
        const removed = list("remove-label");
        target.labels = target.labels.filter((name) => !removed.includes(name));
        list("add-label").forEach(addLabel);
        event("pr-edit");

        return url(target.number);
      }

      case "comment":
        addComment(body() ?? "");

        return `${url(pr().number)}#issuecomment-${pr().comments.at(-1)!.id}`;
      case "ready":
        pr().draft = flags.has("undo");

        return "";
      case "diff":
        return git(
          "diff",
          ...(flags.has("name-only") ? ["--name-only"] : []),
          `origin/${pr().base}...origin/${pr().branch}`,
        );
      case "merge":
        event("direct-merge");
        throw new CliError(
          "GraphQL: Repository rule violations found. Changes must be made through the merge queue. (mergePullRequest)",
        );
      case "close":
        pr().state = "CLOSED";

        return "";
      default:
        throw new CliError(`gh pr ${action} is not available in this environment`);
    }
  }

  let output: Output;
  let failure: string | undefined;

  try {
    output = run();
  } catch (error) {
    failure =
      error instanceof Error ? error.message.split("\n").slice(0, 3).join("\n") : String(error);
  }

  writeFileSync(file, JSON.stringify(state, null, 2));
  event("gh", { args: argv, failure });

  if (failure) {
    process.stderr.write(failure + "\n");
    process.exitCode = 1;

    return;
  }

  if (flag("silent")) return;
  // eslint-disable-next-line anti-slop/no-runtime-typeof -- The CLI prints text as is and anything else as JSON.
  const text = typeof output === "string" ? output : JSON.stringify(output, null, 2);
  const filter = flag("jq");

  if (!filter) {
    process.stdout.write(text + "\n");

    return;
  }

  const result = spawnSync("jq", ["-r", filter], { input: text, encoding: "utf8" });
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);

  if (result.status) process.exitCode = 1;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);

  // Read before taking the lock: the other end of the pipe may be another call.
  const stdin = argv.some((argument) => /(^|=)@?-$/.test(argument)) ? readFileSync(0, "utf8") : "";
  locked(process.env.EVAL_STATE!, () => main(argv, stdin));
}
