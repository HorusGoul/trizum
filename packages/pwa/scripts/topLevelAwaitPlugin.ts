import remapping, { type SourceMapInput } from "@jridgewell/remapping";
import type { Plugin } from "vite-plus";
import topLevelAwait from "vite-plugin-top-level-await";

/**
 * Wraps chunks that use top-level await so they load in Safari, which fails when several
 * modules import one that is still awaiting: https://bugs.webkit.org/show_bug.cgi?id=242740
 *
 * The published plugin learns the build settings from its `config` hook, which Vite skips for
 * plugins applied per environment. It then prints every chunk unminified and leaves its source
 * map describing the code it replaced. Here it receives the settings directly, and the maps of
 * the chunks it rewrites are composed with the originals.
 */
export function topLevelAwaitPlugin(): Plugin {
  return {
    name: "trizum-top-level-await",
    enforce: "post",
    apply: "build",
    async generateBundle(options, bundle, isWrite) {
      const printedMaps = new Map<string, string>();

      const { config, generateBundle } = topLevelAwait({
        onSourceMap: (fileName, map) => printedMaps.set(fileName, map),
      });

      if (!(config instanceof Function) || !(generateBundle instanceof Function)) {
        throw new Error("vite-plugin-top-level-await no longer exposes the hooks this relies on");
      }

      // Vite already compiled the syntax down to the supported browsers, so with "esnext" the
      // plugin leaves the chunks that need no wrapping exactly as they are.
      await config.call(
        this,
        { build: { target: "esnext", minify: this.environment.config.build.minify } },
        { command: "build", mode: this.environment.mode },
      );
      await generateBundle.call(this, options, bundle, isWrite);

      for (const [fileName, printedMap] of printedMaps) {
        const chunk = bundle[fileName];
        const mapAsset = bundle[`${fileName}.map`];

        if (chunk?.type !== "chunk" || !chunk.map || mapAsset?.type !== "asset") continue;

        const original: SourceMapInput = JSON.stringify(chunk.map);

        // The printed map has one source, the chunk as it was before the rewrite.
        const composed = remapping(printedMap, (_source, { depth }) =>
          depth === 1 ? original : null,
        ).toString();

        // Later plugins, such as Vite's preload helper, build on the chunk's own map.
        Object.assign(chunk.map, JSON.parse(composed));
        mapAsset.source = composed;
      }
    },
  };
}
