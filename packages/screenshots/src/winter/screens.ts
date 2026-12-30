const screens = [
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

export type Screen = (typeof screens)[number];

export const frames = screens.map((screen, index) => ({
  screen,
  name: `0${index + 1}-${screen.id}.png`,
}));
