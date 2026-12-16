import type { LinguiConfig } from "@lingui/conf";
import { formatter, parsePoFile } from "@lingui/format-po";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const po = formatter({ origins: false });

// Lingui uses one unindexed msgstr per msgid, including for ICU plurals.
function hasOneTranslationPerMessage(content: string): boolean {
  let awaitingTranslation = false;

  for (const rawLine of content.split(/\r?\n/)) {
    // Match the PO parser's treatment of indentation and obsolete entries.
    const line = rawLine.trimStart().replace(/^#~\s*/, "");

    if (line.startsWith("msgid")) {
      if (awaitingTranslation || !/^msgid\s+"/.test(line)) return false;
      awaitingTranslation = true;
    } else if (line.startsWith("msgstr")) {
      if (!awaitingTranslation || !/^msgstr\s+"/.test(line)) return false;
      awaitingTranslation = false;
    }
  }

  return !awaitingTranslation;
}

const config: LinguiConfig = {
  compileNamespace: "ts",
  sourceLocale: "en",
  format: {
    ...po,
    async parse(content, context) {
      // Extraction can otherwise discard conflict markers and keep the last translation.
      if (/^[ \t]*(?:<<<<<<<|\|{7}|=======|>>>>>>>)/m.test(content)) {
        throw new Error(
          `Resolve the translation conflict in ${context.filename} before extraction.`,
        );
      }

      if (!hasOneTranslationPerMessage(content)) {
        throw new Error(`Expected one translation per message in ${context.filename}.`);
      }

      const catalog = await po.parse(content, context);
      const entries = parsePoFile(content).items;

      if (entries.length !== Object.keys(catalog).length) {
        throw new Error(`Resolve duplicate translations in ${context.filename} before extraction.`);
      }

      return catalog;
    },
  },
  locales: ["en", "es"],
  fallbackLocales: {
    default: "en",
  },
  rootDir,
};

export default config;
