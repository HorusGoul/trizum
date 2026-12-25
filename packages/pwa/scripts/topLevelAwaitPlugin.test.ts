import { spawnSync } from "node:child_process";
import { SourceMap } from "node:module";
import { build, type Plugin } from "vite";
import { expect, test } from "vite-plus/test";
import { topLevelAwaitPlugin } from "./topLevelAwaitPlugin.ts";

test("preserves hoisted function aliases when building a top-level-await module", async () => {
  // Sentry's span helpers alias a function before its declaration. Losing hoisting
  // here crashes production initialization before React can render.
  const source = `
    const getRootSpan = getSegmentSpan;
    const getAsyncSpan = getSegmentSpanAsync;
    const getSpanIterator = iterateSpan;
    function getSegmentSpan(span) { return span; }
    async function getSegmentSpanAsync(span) { return span; }
    function* iterateSpan(span) { yield span; }
    const order = [];
    class Marker { static { order.push("class"); } }
    order.push("after");
    await Promise.resolve();
    export { getRootSpan, getSegmentSpan, getAsyncSpan, getSegmentSpanAsync, getSpanIterator, iterateSpan, Marker, order };
  `;

  const result = await build({
    configFile: false,
    logLevel: "silent",
    plugins: [
      {
        name: "hoisting-regression-fixture",
        resolveId: (id) => (id === "virtual:hoisting" ? id : undefined),
        load: (id) => (id === "virtual:hoisting" ? source : undefined),
      },
      topLevelAwaitPlugin(),
    ],
    build: {
      write: false,
      target: "esnext",
      minify: false,
      rolldownOptions: {
        input: "virtual:hoisting",
        preserveEntrySignatures: "strict",
        output: { format: "es" },
      },
    },
  });

  const bundle = Array.isArray(result) ? result[0] : result;

  if (!("output" in bundle)) throw new Error("Expected a completed fixture build");
  const output = bundle.output;
  const entry = output.find((chunk) => chunk.type === "chunk" && chunk.isEntry);
  expect(entry?.type).toBe("chunk");

  if (entry?.type !== "chunk") throw new Error("Missing regression fixture entry");

  const execution = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `const fixture = await import(${JSON.stringify("data:text/javascript;base64," + Buffer.from(entry.code).toString("base64"))});
       await fixture.__tla;
       if (fixture.getRootSpan(123) !== 123) throw new Error("sync alias lost");
       if (await fixture.getAsyncSpan(456) !== 456) throw new Error("async alias lost");
       if (fixture.getSpanIterator(789).next().value !== 789) throw new Error("generator alias lost");
       if (fixture.order.join(",") !== "class,after") throw new Error("class order changed");`,
    ],
    { encoding: "utf8" },
  );

  expect(execution.stderr).toBe("");
  expect(execution.status).toBe(0);
});

test("minifies wrapped chunks, keeps the others untouched, and maps both to their sources", async () => {
  const modules = new Map([
    [
      "virtual:waiting",
      `export let answer;
      // This comment only exists in the source.
      const pending = Promise.resolve("needle in the waiting module");
      answer = await pending;
      export const load = () => import("virtual:plain");`,
    ],
    [
      "virtual:plain",
      `// This comment only exists in the source.
      export const describePlain = (value) => "needle in the plain module" + value;`,
    ],
  ]);

  async function buildOutput(plugins: Plugin[]) {
    const result = await build({
      configFile: false,
      logLevel: "silent",
      plugins: [
        {
          name: "source-map-fixture",
          resolveId: (id) => (modules.has(id) ? id : undefined),
          load: (id) => modules.get(id),
        },
        ...plugins,
      ],
      build: {
        write: false,
        target: "esnext",
        minify: true,
        sourcemap: true,
        rolldownOptions: {
          input: "virtual:waiting",
          preserveEntrySignatures: "strict",
          output: { format: "es" },
        },
      },
    });

    const bundle = Array.isArray(result) ? result[0] : result;

    if (!("output" in bundle)) throw new Error("Expected a completed fixture build");

    return bundle.output;
  }

  const output = await buildOutput([topLevelAwaitPlugin()]);
  const untouched = await buildOutput([]);

  /** The chunk containing `needle`, and the source position its map gives for it. */
  function find(needle: string, chunks = output) {
    const chunk = chunks.find((item) => item.type === "chunk" && item.code.includes(needle));

    if (chunk?.type !== "chunk") throw new Error(`No chunk contains ${needle}`);
    const asset = chunks.find((item) => item.fileName === `${chunk.fileName}.map`);

    if (asset?.type !== "asset") throw new Error(`No source map for ${chunk.fileName}`);
    const before = chunk.code.slice(0, chunk.code.indexOf(needle)).split("\n");
    const map = new SourceMap(JSON.parse(String(asset.source)));
    const entry = map.findEntry(before.length - 1, before.at(-1)!.length);

    return { code: chunk.code, entry };
  }

  const waiting = find("needle in the waiting module");
  expect(waiting.code).toContain("__tla");
  expect(waiting.code).not.toContain("\n ");
  expect(waiting.entry).toMatchObject({
    originalSource: expect.stringMatching(/virtual:waiting$/),
    originalLine: 2,
  });

  const plain = find("needle in the plain module");
  expect(plain.code).toBe(find("needle in the plain module", untouched).code);
  expect(plain.entry).toMatchObject({
    originalSource: expect.stringMatching(/virtual:plain$/),
    originalLine: 1,
  });
});
