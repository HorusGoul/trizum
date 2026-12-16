import { describe, expect, it } from "vite-plus/test";
import { checkAndroidGradle } from "./run-android-gradle.js";

// Reduced from Check Android on candidate #731, including Gradle's disabled-repository cascade.
const pom =
  "https://repo.maven.apache.org/maven2/commons-io/commons-io/2.16.1/commons-io-2.16.1.pom";

const dependency = `   > Could not resolve commons-io:commons-io:2.16.1.
     Required by:
         buildscript of root project 'android' > com.android.tools.build:gradle:9.4.1
      > Could not resolve commons-io:commons-io:2.16.1.
         > Could not get resource '${pom}'.
            > Could not GET '${pom}'.
               > Received status code 429 from server: Too Many Requests`;

const disabled = dependency.replace(
  "      > Could not resolve",
  "      > Repository MavenRepo is disabled due to earlier error below:\n         > Could not resolve",
);

const throttled = `FAILURE: Build failed with an exception.

* What went wrong:
A problem occurred configuring root project 'android'.
> Could not resolve all artifacts for configuration 'classpath'.
${dependency}
${disabled}
> There are 37 more failures with identical causes.

* Try:
> Run with --info or --debug option to get more log output.

BUILD FAILED in 14s
`;

describe("Check Android Gradle recovery", () => {
  it.each([
    { code: 0, log: "BUILD SUCCESSFUL" },
    { code: 1, log: throttled },
    { code: 2, log: "Execution failed for task ':app:lintDebug'." },
  ])("backs off once and returns the second result ($code)", async (second) => {
    const calls: (string | number)[] = [];

    async function run() {
      calls.push("gradle");

      return calls.length === 1 ? { code: 1, log: throttled } : second;
    }

    async function wait(ms: number) {
      calls.push(ms);
    }

    expect(await checkAndroidGradle(run, wait)).toBe(second.code);
    expect(calls).toEqual(["gradle", 30_000, "gradle"]);
  });

  it.each([
    ["success", 0, throttled],
    ["unexpected exit", 2, throttled],
    ["no output", 1, ""],
    ["unrelated 429", 1, "Received status code 429 from server: Too Many Requests"],
    ["compilation", 1, "Execution failed for task ':app:compileDebugJavaWithJavac'."],
    ["lint", 1, "Lint found errors in the project"],
    ["assertion", 1, "> Task :app:testDebugUnitTest FAILED\njava.lang.AssertionError"],
    ["task already started", 1, "> Task :app:lintDebug FAILED\n" + throttled],
    [
      "mixed causes",
      1,
      throttled.replace("429 from server: Too Many Requests", "403 from server: Forbidden"),
    ],
    ["unresolved dependency", 1, throttled.replace(disabled, "   > Could not find example:lib:1.")],
    ["another repository", 1, throttled.replaceAll("repo.maven.apache.org", "example.org")],
    ["mismatched GET", 1, throttled.replace(pom, pom + ".pom")],
    ["additional error", 1, throttled.replace("* Try:", "> java.lang.AssertionError\n* Try:")],
    ["multiple failures", 1, throttled + throttled],
    ["truncated log", 1, throttled.split("BUILD FAILED")[0]!],
  ] as const)("does not retry %s", async (_, code, log) => {
    let attempts = 0;

    async function run() {
      attempts++;

      return { code, log };
    }

    async function wait() {
      throw new Error("Unexpected retry");
    }

    expect(await checkAndroidGradle(run, wait)).toBe(code);
    expect(attempts).toBe(1);
  });
});
