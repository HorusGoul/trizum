import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";

const retryDelaySeconds = 30;
const maxLogLength = 2 * 1024 * 1024;

function isThrottledDependency(block: string) {
  const lines = block.split("\n").map((line) => line.trim());
  const module = /^> Could not resolve [\w.-]+:[\w.-]+:[\w.+-]+\.$/;

  if (!module.test(lines.shift() ?? "") || lines.shift() !== "Required by:") return false;

  while (lines[0]?.startsWith("buildscript of root project 'android'")) lines.shift();

  // Gradle repeats the original download failure for dependencies of a disabled repository.
  if (lines[0] === "> Repository MavenRepo is disabled due to earlier error below:") lines.shift();

  const [resolution, download, request, status] = lines;

  if (lines.length !== 4 || !resolution || !module.test(resolution)) return false;

  const resource = download?.match(
    /^> Could not get resource '(https:\/\/repo\.maven\.apache\.org\/maven2\/[\w./+-]+\.pom)'\.$/,
  );

  return (
    !!resource &&
    request === `> Could not GET '${resource[1]}'.` &&
    status === "> Received status code 429 from server: Too Many Requests"
  );
}

function isThrottledClasspath(log: string) {
  // Only retry a single root configuration failure, before any Android task has run.
  if (/^> Task /m.test(log) || log.match(/^FAILURE:/gm)?.length !== 1) return false;

  if (!/\nBUILD FAILED in [\dhms .]+\s*$/.test(log)) return false;

  const header = [
    "FAILURE: Build failed with an exception.",
    "",
    "* What went wrong:",
    "A problem occurred configuring root project 'android'.",
    "> Could not resolve all artifacts for configuration 'classpath'.",
  ].join("\n");

  const start = log.indexOf(header);
  const end = log.indexOf("\n* Try:", start);

  if (start < 0 || end < 0) return false;

  const causes = log
    .slice(start + header.length, end)
    .trim()
    .replace(/\n> There are \d+ more failures with identical causes\.$/, "");

  return causes.split(/\n   (?=> Could not resolve )/).every(isThrottledDependency);
}

async function runGradle() {
  const child = spawn("./gradlew", process.argv.slice(2), { stdio: ["inherit", "pipe", "pipe"] });
  let log = "";

  function capture(chunk: Buffer) {
    if (log.length <= maxLogLength) log += chunk.toString();
  }

  child.stdout.on("data", capture).pipe(process.stdout);
  child.stderr.on("data", capture).pipe(process.stderr);
  await once(child, "close");

  return {
    code: child.exitCode ?? 1,
    log: child.exitCode === 1 && log.length <= maxLogLength ? log : "",
  };
}

export async function checkAndroidGradle(
  run: () => Promise<{ code: number; log: string }>,
  wait: (ms: number) => Promise<void> = sleep,
) {
  const first = await run();

  if (first.code !== 1 || !isThrottledClasspath(first.log)) return first.code;

  process.stderr.write(
    `Maven Central HTTP 429 resolving Android classpath. Retrying Gradle once in ${retryDelaySeconds}s.\n`,
  );
  await wait(retryDelaySeconds * 1000);
  const retry = await run();
  process.stderr.write(`Android Gradle retry exited with code ${retry.code}\n`);

  return retry.code;
}

if (import.meta.main) {
  process.exitCode = await checkAndroidGradle(runGradle);
}
