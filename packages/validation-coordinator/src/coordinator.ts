import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type Job = {
  id: number;
  tree: string;
  operation: string;
  owner: number;
  child: number | null;
};

function alive(pid: number) {
  try {
    process.kill(pid, 0);

    // On Linux an unreaped process still answers signal 0 but cannot write.
    if (process.platform === "linux") {
      const status = readFileSync(`/proc/${pid}/status`, "utf8");

      return !/^State:\s+Z\b/m.test(status);
    }

    return true;
  } catch (error) {
    // Lack of permission or an unavailable procfs cannot prove the writer stopped.
    return !(error instanceof Error && "code" in error && error.code === "ESRCH");
  }
}

function isBrowser(operation: string) {
  return operation === "e2e" || operation === "visual";
}

/** Reserve capacity for earlier runnable requests even if a newer process wakes first. */
export function canStart(jobs: Job[], next: Job, capacity: number) {
  function runnable(candidate: Job) {
    return !jobs.some(
      (job) =>
        (job.child !== null || job.id < candidate.id) &&
        (job.tree === candidate.tree ||
          (isBrowser(job.operation) && isBrowser(candidate.operation))),
    );
  }

  if (!runnable(next)) return false;

  const reserved = jobs.filter((job) => job.child !== null || (job.id < next.id && runnable(job)));

  return reserved.length < capacity;
}

function gitPath(arg: string) {
  return realpathSync(
    execFileSync("git", ["rev-parse", "--path-format=absolute", arg], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trimEnd(),
  );
}

export function queuePath() {
  return join(gitPath("--git-common-dir"), "trizum-validation.sqlite");
}

/** A local SQLite transaction protects each decision. Never hold it while waiting or running a task. */
export function openQueue() {
  const tree = gitPath("--show-toplevel");
  const db = new DatabaseSync(queuePath(), { timeout: 5000 });

  db.exec(`CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT UNIQUE NOT NULL, tree TEXT NOT NULL,
    operation TEXT NOT NULL, owner INTEGER NOT NULL, child INTEGER
  ) STRICT`);

  function transaction<T>(work: (jobs: Job[]) => T) {
    db.exec("BEGIN IMMEDIATE");

    try {
      // SAFETY: The strict table constrains all five fields of each row.
      const rows = db
        .prepare("SELECT id, tree, operation, owner, child FROM jobs ORDER BY id")
        .all() as Job[];

      const jobs = rows.filter((job) => {
        if (alive(job.owner) || (job.child && alive(job.child))) return true;
        db.prepare("DELETE FROM jobs WHERE id = ?").run(job.id);

        return false;
      });

      const result = work(jobs);
      db.exec("COMMIT");

      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  return {
    status: () => transaction((jobs) => jobs),
    owns(token: string) {
      return Boolean(
        db
          .prepare("SELECT 1 FROM jobs WHERE token = ? AND tree = ? AND child IS NOT NULL")
          .get(token, tree),
      );
    },
    enqueue(token: string, operation: string) {
      const row = db
        .prepare("INSERT INTO jobs(token,tree,operation,owner) VALUES(?,?,?,?)")
        .run(token, tree, operation, process.pid);

      return Number(row.lastInsertRowid);
    },
    start(id: number, capacity: number, launch: () => number) {
      return transaction((jobs) => {
        const job = jobs.find((entry) => entry.id === id);

        if (!job) throw new Error("Validation request disappeared");

        if (!canStart(jobs, job, capacity)) return false;

        db.prepare("UPDATE jobs SET child = ? WHERE id = ?").run(launch(), id);

        return true;
      });
    },
    release(id: number) {
      db.prepare("DELETE FROM jobs WHERE id = ?").run(id);
    },
    close: () => db.close(),
  };
}
