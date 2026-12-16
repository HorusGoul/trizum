import type { LinguiConfig } from "@lingui/conf";
import { formatter, parsePoFile } from "@lingui/format-po";
import { fileURLToPath } from "node:url";

const rootDir = fileURLToPath(new URL(".", import.meta.url));
const po = formatter({ origins: false });

const config: LinguiConfig = {
  compileNamespace: "ts",
  sourceLocale: "en",
  format: {
    ...po,
    async parse(content, context) {
      // Extraction can otherwise discard conflict markers and keep the last translation.
      if (/^(?:<<<<<<<|\|{7}|=======|>>>>>>>)/m.test(content)) {
        throw new Error(
          `Resolve the translation conflict in ${context.filename} before extraction.`,
        );
      }

      // Lingui uses one msgstr per msgid, including for ICU plurals.
      const messages = content.split(/^msgid\s/m).slice(1);

      if (messages.some((message) => message.match(/^msgstr\s/gm)?.length !== 1)) {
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
