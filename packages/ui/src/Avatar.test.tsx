import { setupI18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vite-plus/test";
import { Avatar } from "@trizum/ui/Avatar";

function render(name: string) {
  const html = renderToStaticMarkup(
    <I18nProvider i18n={setupI18n({ locale: "en", messages: { en: {} } })}>
      <Avatar name={name} />
    </I18nProvider>,
  );

  return { text: html.replace(/<[^>]*>/g, ""), color: /\bbg-\S+/.exec(html)?.[0] };
}

test.each([
  ["Ana", "A"],
  ["Ana María López", "AM"],
  [" Ana ", "A"],
  ["Ana  López", "AL"],
  ["😀 Ana", "😀A"],
  ["👍🏽 Ana", "👍🏽A"],
  ["🇪🇸 Ana", "🇪🇸A"],
])("shows the initials of %j", (name, initials) => {
  expect(render(name)).toEqual({ text: initials, color: expect.any(String) });
});

test.each(["", " ", "\t "])("renders a colored circle for the blank name %j", (name) => {
  expect(render(name)).toEqual({ text: "", color: expect.any(String) });
});
