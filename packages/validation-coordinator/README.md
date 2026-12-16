# Local validation coordinator

The root `vp run check`, `vp run test` and `vp run build` tasks, plus the PWA
check, test, build, Playwright and gallery capture tasks, enter the queue before
their prerequisites run. Start them as usual. Inspect waiting and running jobs
with `vp run validation:status`. A null child PID means the request is waiting.
Use Ctrl-C in the requesting terminal to cancel it.

The root links `trizum-validate` to the TypeScript entry point so it works
immediately after `vp install`, before any package builds.
Each local Git clone has one SQLite queue in its common Git directory.
Linked worktrees share two running slots and one browser slot. One worktree
can run one top-level request at a time because code generation, Wrangler
state and build outputs share paths. The oldest runnable requests get the
available slots. A request blocked on a worktree or browser leaves capacity
for unrelated work. Nested tasks reuse a running request for that worktree.
The queue stores operation names and process metadata and omits command arguments.
If a coordinator dies, its direct child retains the slot until it exits.
On Linux, a zombie no longer holds a slot. Nested and bypassed builds stay
in the caller's process group so a browser timeout can stop the whole build.
A surviving descendant of a terminated child is outside this check.

To schedule an additional command from the root, run
`vp exec trizum-validate test <command> [args...]`.
Use `e2e` or `visual` for a browser request. Set
`TRIZUM_VALIDATION_MAX_CONCURRENCY=1` consistently across shells on a smaller
machine. CI skips scheduling. Set `TRIZUM_VALIDATION_COORDINATOR_DISABLE=1`
to bypass it for a single invocation. If the common Git directory is read-only,
use that override and run one task at a time. Queue status still requires
access to the database. Direct commands such as `vp test`,
long-running dev servers, other clones and other machines run independently.
A prebuilt test uses the current build on disk. Use `test:e2e` to keep its
build and browser run together.
