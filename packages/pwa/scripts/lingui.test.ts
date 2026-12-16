import { createCompiledCatalog, getCatalogs } from "@lingui/cli/api";
import { makeConfig } from "@lingui/conf";
import { formatter } from "@lingui/format-po";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vite-plus/test";
import config from "../lingui.config.ts";

async function fixture() {
  const rootDir = await mkdtemp(join(tmpdir(), "trizum-lingui-"));
  onTestFinished(() => rm(rootDir, { recursive: true, force: true }));
  const options = makeConfig({ ...config, rootDir });
  const [catalog] = await getCatalogs(options);
  const source = join(rootDir, "labels.ts");
  await writeFile(
    source,
    `
    import { msg } from "@lingui/core/macro";
    export const open = msg({ message: "Open", context: "verb", comment: "Button label" });
    export const status = msg({ message: "Open", context: "status" });
    export const count = msg({ id: "expenses", message: "{count, plural, one {# expense} other {# expenses}} for {name}" });
  `,
  );
  const extract = { files: [rootDir], clean: false, overwrite: false, orderBy: options.orderBy };
  const [legacy] = await getCatalogs({ ...options, format: formatter() });
  const catalogs = await legacy.make(extract);

  if (!catalogs) throw new Error("Could not extract the fixture");

  for (const message of Object.values(catalogs.es)) {
    if (message.context === "verb") {
      message.translation = "Abrir";
      message.extra = { translatorComments: ["Use the infinitive"] };
    } else if (message.context === "status") {
      message.translation = "Abierto";
    }
  }

  catalogs.es.expenses.translation = "{count, plural, one {# gasto} other {# gastos}} de {name}";
  await legacy.write("es", catalogs.es);

  return { catalog, source, extract, options };
}

test("extracting after moving source removes only PO references and compiles both locales", async () => {
  const { catalog, source, extract, options } = await fixture();
  const read = (locale: string) => readFile(catalog.getFilename(locale), "utf8");
  const english = await read("en");
  const spanish = await read("es");
  expect(spanish).toContain("# Use the infinitive\n#. Button label");
  await rename(source, join(options.rootDir, "moved.ts"));

  for (const original of [english, spanish]) expect(original).toContain("#: labels.ts:");

  for (let pass = 0; pass < 2; pass++) {
    await catalog.make(extract);
    expect(await read("en")).toBe(english.replace(/^#:.*\n/gm, ""));
    expect(await read("es")).toBe(spanish.replace(/^#:.*\n/gm, ""));
  }

  for (const locale of ["en", "es"]) {
    const { messages, missing } = await catalog.getTranslations(locale, {
      ...options,
      missingBehavior: "catalog",
    });

    expect(missing).toEqual([]);
    expect(Object.keys(messages)).toHaveLength(3);
    expect(createCompiledCatalog(locale, messages, { strict: true }).errors).toEqual([]);
  }
});

test.each([
  {
    reason: "conflict markers",
    content:
      'msgid "Open"\n<<<<<<< HEAD\nmsgstr "Abrir"\n=======\nmsgstr "Abierto"\n>>>>>>> branch',
    error: /translation conflict/,
  },
  {
    reason: "duplicate keys",
    content: 'msgid "Open"\nmsgstr "Abrir"\n\nmsgid "Open"\nmsgstr "Abierto"',
    error: /duplicate translations/,
  },
  {
    reason: "two translations for one key",
    content: 'msgid "Open"\nmsgstr "Abrir"\nmsgstr "Abierto"\n\nmsgid "Incomplete"',
    error: /one translation per message/,
  },
  {
    reason: "an indented second translation",
    content: 'msgid "Open"\nmsgstr "Abrir"\n  msgstr "Abierto"',
    error: /one translation per message/,
  },
  {
    reason: "an indexed second translation",
    content: 'msgid "Open"\nmsgstr "Abrir"\nmsgstr[0] "Abierto"',
    error: /one translation per message/,
  },
  {
    reason: "a single indexed translation under an indented key",
    content: '  msgid "Open"\n  msgstr[0] "Abrir"',
    error: /one translation per message/,
  },
])("extraction leaves translations with $reason untouched", async ({ content, error }) => {
  const { catalog, extract } = await fixture();
  const filename = catalog.getFilename("es");
  await writeFile(filename, content);
  await expect(catalog.make(extract)).rejects.toThrow(error);
  expect(await readFile(filename, "utf8")).toBe(content);
});
