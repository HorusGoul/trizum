import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/**
 * Babel preset that adds a core-js import for each built-in the build targets
 * lack. It lives in its own module so babel can load it in worker threads.
 *
 * @param {unknown} _api
 * @param {{ coreJsVersion: string; resolveFrom: string }} options
 */
export default function polyfillBuiltInsPreset(_api, { coreJsVersion, resolveFrom }) {
  return {
    plugins: [
      [
        require.resolve("babel-plugin-polyfill-corejs3"),
        // Resolve core-js from this package so modules in other workspace
        // packages and dependencies can import it.
        { method: "usage-global", version: coreJsVersion, absoluteImports: resolveFrom },
      ],
    ],
  };
}
