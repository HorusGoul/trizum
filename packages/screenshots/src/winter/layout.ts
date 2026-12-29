import { readFileSync } from "node:fs";
import type { StoreLocale } from "../store-design.ts";

const assets = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const gondola = assets("./trip.svg");
const celebration = assets("./event.svg");
const characters = assets("../../../pwa/src/components/onboarding/cast.svg");

const font = readFileSync(
  new URL(import.meta.resolve("@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")),
).toString("base64");

export const screens = [
  {
    id: "expenses",
    en: "Split trip costs with friends",
    es: "Reparte los gastos del viaje",
    color: "#dcf2ff",
  },
  {
    id: "balances",
    en: "See who owes you\nand how much",
    es: "Mira quién te debe dinero y cuánto",
    color: "#ffb29c",
  },
  {
    id: "editor",
    en: "Choose who shares each expense",
    es: "Elige con quién compartes cada gasto",
    color: "#ffdb84",
  },
  {
    id: "detail",
    en: "$80 for the cabin,\n$20 each",
    es: "De los 80 € solo te tocan 20 €",
    color: "#c2eeea",
  },
  { id: "stats", en: "See who paid what", es: "Mira cuánto ha\npagado cada uno", color: "#c6cefe" },
  { id: "home", en: "Your balance in each group", es: "Tu saldo en cada grupo", color: "#afe6ff" },
] as const;

type Screen = (typeof screens)[number];

export type Format = "iphone" | "android" | "ipad" | "feature";

const ornaments = {
  balances: { first: 2, second: 3, wave: "#afe6ff", bottom: "#dcf2ff" },
  detail: { first: 3, second: 1, wave: "#c6cefe", bottom: "#afe6ff" },
  stats: { first: 11, second: 2, wave: "#dcf2ff", bottom: "#ffdb84" },
  editor: { first: 1, second: 0, wave: "#ffb29c", bottom: "#c6cefe" },
};

function layer(
  content: string,
  x: number,
  y: number,
  width: number,
  height: number | "auto",
  css = "",
) {
  const size = height === "auto" ? height : `${height}px`;

  return `<div style="position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${size};${css}">${content}</div>`;
}

function character(id: number, x: number, y: number, size: number, angle: number) {
  const art = characters
    .replace("</svg>", `<use href="#avatar${id}"/></svg>`)
    .replaceAll(/(v2b\d+)/g, `one${id}$1`)
    .replaceAll("avatar", `a${id}a`);

  return layer(art, x, y, size, size, `transform:rotate(${angle}deg);z-index:2;`);
}

function star(x: number, y: number, size: number) {
  return layer(
    '<svg viewBox="0 0 24 32"><path fill="#fffbdf" d="M12 0Q13 15 24 16Q13 17 12 32Q11 17 0 16Q11 15 12 0"/></svg>',
    x,
    y,
    size,
    size * 1.333,
  );
}

function headline(
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size: number,
  left = false,
) {
  return layer(
    `<h1 style="font-size:${size}px;text-align:${left ? "left" : "center"}">${text.replaceAll(" €", " €").replaceAll("\n", left ? " " : "<br>")}</h1>`,
    x,
    y,
    w,
    h,
    `display:flex;align-items:center;justify-content:${left ? "flex-start" : "center"};z-index:3;`,
  );
}

function feature(locale: StoreLocale, bg: string) {
  const slogan =
    locale === "en" ? "Split the bills. Hit the slopes." : "Gastos de viaje, sin líos.";

  return (
    layer(gondola, 435, -51, 595, 597) +
    layer(
      "",
      0,
      0,
      660,
      500,
      `background:linear-gradient(90deg,${bg} 0%,${bg} 68%,transparent 91%)`,
    ) +
    star(398, 61, 30) +
    star(49, 407, 21) +
    layer(
      "trizum",
      66,
      86,
      320,
      42,
      "font-weight:900;letter-spacing:-.068em;font-size:43px;z-index:3",
    ) +
    headline(slogan, 63, 143, 422, 210, 63, true)
  );
}

function ipad(screen: Screen, locale: StoreLocale, shot: string) {
  const { id, color } = screen;

  const art =
    id === "expenses" || id === "home"
      ? layer(id === "home" ? celebration : gondola, 364, -53, 327, 307)
      : character(ornaments[id].first, 467, 24, 164, 9) +
        character(ornaments[id].second, 374, 85, 134, -9);

  const offset = id === "home" ? -65 : id === "editor" ? -242 : 0;

  return (
    art +
    layer("", 0, 0, 525, 320, `background:linear-gradient(90deg,${color} 68%,transparent)`) +
    headline(screen[locale], 28, 36, 347, 173, 54, true) +
    layer(
      `<img width="949" style="margin-left:-158px;margin-top:${offset}px" src="${shot}">`,
      28,
      232,
      632,
      810,
      "overflow:hidden;border-radius:26px;box-shadow:0 12px 40px #13184026",
    )
  );
}

function phone(screen: Screen, locale: StoreLocale, shot: string, android: boolean) {
  const { id, color } = screen;

  const w = android ? 432 : 440,
    h = android ? 768 : 956;

  const stars = star(7, 40, 13) + star(w - 35, 123, 14) + star(34, 141, 8);

  const image = (x: number, y: number, radius: number) => {
    const width = w - 2 * x;

    const offset =
      id === "home"
        ? -0.177 * width
        : id === "editor"
          ? -(locale === "es" ? 0.718 : 0.675) * width
          : 0;

    return layer(
      `<img width="100%" style="margin-top:${offset}px" src="${shot}">`,
      x,
      y,
      width,
      "auto",
      `overflow:hidden;border-radius:${radius}px;box-shadow:0 12px 40px #13184026,0 1px 5px #13184019;`,
    );
  };

  if (id === "expenses" || id === "home") {
    const width = w * 1.01,
      height = width * (android ? 0.95 : 1.067),
      y = h * 0.5 - height,
      top = h * 0.461;

    return (
      layer(id === "home" ? celebration : gondola, (w - width) * 0.5, y, width, height) +
      layer(
        "",
        0,
        0,
        w,
        Math.max(153, y + height * 0.47),
        `background:linear-gradient(180deg,${color} 0%,${color} 48%,transparent 94%)`,
      ) +
      headline(screen[locale], 20, 10, w - 40, top * 0.355, android ? 43 : 48) +
      stars +
      image(23, top, 31)
    );
  }

  const { first, second, wave, bottom } = ornaments[id];
  const top = android ? 163 : 191;

  let html =
    layer(
      `<svg viewBox="0 0 440 1000" preserveAspectRatio="none" style="height:100%;width:100%"><path d="M0 530 Q160 438 440 598V1000H0Z" fill="${wave}"/><path d="M0 740Q124 840 440 637V1000H0Z" fill="${bottom}"/></svg>`,
      0,
      0,
      w,
      h,
    ) +
    headline(screen[locale], 26, 16, w - 52, top - 57, 46) +
    stars;

  if (id === "editor") {
    html +=
      layer(character(first, w - 77, top - 48, 53, 10), 0, 0, w, h, "z-index:0") +
      image(20, top, 30);

    if (!android)
      for (let n = 0; n < 4; n++)
        html += character(n, 38 + 93 * n, h - 136 + (n % 2 ? 7 : -5), 87, n % 2 ? 7 : -8);

    return html;
  }

  const y = h * (id === "balances" ? (android ? 0.778 : 0.704) : android ? 0.858 : 0.807);

  return (
    html +
    image(android && id !== "balances" ? 45 : 24, top, 30) +
    layer(
      `<svg viewBox="0 0 440 300" preserveAspectRatio="none" style="height:100%;width:100%"><path d="M0 50Q155 -20 440 42V300H0Z" fill="${bottom}"/></svg>`,
      0,
      y,
      w,
      h - y + 5,
    ) +
    character(first, w * 0.47, y - 11, android ? 113 : 164, 9) +
    character(second, w * 0.2, y - 4, android ? 103 : 131, -9) +
    star(65, y + 21, 23) +
    star(w - 70, y + 53, 15)
  );
}

export function layout(screen: Screen, locale: StoreLocale, format: Format, png: Buffer) {
  const shot = "data:image/png;base64," + png.toString("base64");

  const content =
    format === "feature"
      ? feature(locale, screen.color)
      : format === "ipad"
        ? ipad(screen, locale, shot)
        : phone(screen, locale, shot, format === "android");

  return `<!doctype html><meta charset="UTF-8"><style>
    @font-face{font-family:Inter;src:url(data:font/woff2;base64,${font});font-weight:100 900}
    *{box-sizing:border-box;animation:none!important}
    body{margin:0;font-family:Inter,sans-serif;overflow:hidden;color:#132852;background:${screen.color}}
    svg,img{display:block}
    h1{width:100%;margin:0;letter-spacing:-.057em;font-weight:880;line-height:1.02;text-wrap:balance}
  </style>${content}`;
}
