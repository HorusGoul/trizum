export const HEADER_DURATION = 20;

/**
 * Monochrome, matching the app: black canvas and neutral shades, with the accent
 * and the character colours as the only hues.
 */
export const palette = {
  bg: "#000000",
  card: "#171717",
  surface: "#262626",
  line: "#404040",
  text: "#fafafa",
  muted: "#a3a3a3",
  blue: "#3b82f6",
  bright: "#60a5fa",
  coral: "#ff91a8",
  teal: "#76d8c5",
  ink: "#0a0a0a",
};

export const peopleColors = [palette.bright, palette.coral, palette.teal],
  peopleNames = ["Ana", "Ben", "Cora"],
  expenseAmounts = [6000, 3000, 3000],
  expenseStarts = [0.25, 3.45, 6.65];

export const balanceStates = [
  [0, 0, 0],
  [4000, -2000, -2000],
  [3000, 0, -3000],
  [2000, -1000, -1000],
  [1000, 0, -1000],
  [0, 0, 0],
];

export type Locale = "en" | "es";

export const creativeCopy = {
  en: {
    intro: "Split the good times.",
    labels: ["Dinner", "Taxi", "Tickets"],
    each: "per person",
    settle: "Settle up.",
    done: "All square.",
    back: "to receive",
    owes: "owes",
    even: "even",
    settled: "settled",
    total: "Trip total",
    expenses: "3 expenses",
  },
  es: {
    intro: "Comparte los gastos.",
    labels: ["Cena", "Taxi", "Entradas"],
    each: "por persona",
    settle: "Hora de saldar cuentas",
    done: "Todo saldado",
    back: "por recibir",
    owes: "debe",
    even: "al día",
    settled: "saldado",
    total: "Total del viaje",
    expenses: "3 gastos",
  },
};
