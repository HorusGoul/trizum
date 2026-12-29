import { mkdir, writeFile } from "node:fs/promises";
import { expect, test } from "../harness/trizum.fixture";
import { activeMenu, activeScreen, waitForStackSettled } from "../harness/activeScreen";
import { stableScreenshot } from "../harness/stableScreenshot";
import { PartyPage } from "../pages/party.page";
import { HomePage } from "../pages/home.page";
import type { MigrationData } from "../../src/models/migrationData";

const base = "../screenshots/.captures/winter";
const day = new Date("2026-02-15T16:30:00Z");

type Bill = [string, number, number | number[], number, number[]?];

function group(name: string, symbol: string, people: string[], bills: Bill[]): MigrationData {
  const id = (index: number) => "p" + index;

  return {
    party: {
      type: "party",
      name,
      symbol,
      currency: "EUR",
      description: "",
      participants: Object.fromEntries(people.map((name, i) => [id(i), { name, id: id(i) }])),
    },
    expenses: bills.map(([name, amount, by, hours, subset]) => {
      const payers = Array.isArray(by) ? by : [by];

      return {
        name,
        paidAt: new Date(day.getTime() - hours * 3600000).toISOString(),
        paidBy: Object.fromEntries(
          payers.map((i) => [id(i), Math.round((amount * 100) / payers.length)]),
        ),
        shares: Object.fromEntries(
          (subset ?? people.map((_, i) => i)).map((i) => [
            id(i),
            { type: "divide" as const, value: 1 },
          ]),
        ),
        photos: [],
      };
    }),
    photos: [],
  };
}

for (const { profile, width, height, dpr } of [
  { profile: "phone", width: 390, height: 844, dpr: 3 },
  { profile: "ipad", width: 1032, height: 1376, dpr: 2 },
  { profile: "tablet", width: 1280, height: 720, dpr: 2 },
])
  for (const lang of ["en", "es"] as const) {
    test.describe(profile + " " + lang, () => {
      const es = lang === "es";
      const l = (en: string, spanish: string) => (es ? spanish : en);
      test.use({
        viewport: { width, height },
        deviceScaleFactor: dpr,
        isMobile: true,
        hasTouch: true,
        reducedMotion: "reduce",
        colorScheme: "light",
        locale: l("en-US", "es-ES"),
        timezoneId: l("America/Denver", "Europe/Madrid"),
      });
      test("store masters", async ({ page, harness }) => {
        test.setTimeout(80000);
        const dir = `${base}/${lang}/${profile}`;
        await mkdir(dir, { recursive: true });

        const save = async (name: string) => {
          const png = await stableScreenshot(page, "viewport");
          expect(png.readUInt32BE(16)).toBe(width * dpr);
          expect(png.readUInt32BE(20)).toBe(height * dpr);
          await writeFile(dir + "/" + name + ".png", png);
        };

        const me = l("Alex", "Álex");

        const fixtures = [
          group(
            l("Ski trip", "Viaje de esquí"),
            "⛷️",
            [me, l("Lily", "Lucía"), l("Max", "Pablo"), l("Jo", "Marta")],
            [
              [l("Cabin", "Cabaña"), 80, 0, 26],
              [l("Ski passes", "Forfaits"), 40, 1, 8],
              [l("Lunch", "Comida"), 40, 2, 3],
            ],
          ),
          group(
            l("Our place", "Nuestra casa"),
            "🏡",
            [me, l("Eli", "Cris")],
            [
              [l("Supermarket", "Supermercado"), 48, 0, 1],
              [l("Pizza night", "Noche de pizza"), 24, 1, 20],
              [l("Electricity", "Factura de la luz"), 64, 0, 51],
              [l("Internet", "Internet"), 32, 1, 120],
              [l("Rent", "Alquiler"), 840, [0, 1], 336],
            ],
          ),
          group(
            l("Lake weekend", "Finde en el lago"),
            "🏕️",
            [
              me,
              l("Maya", "María"),
              "Leo",
              "Inés",
              "Nico",
              "Sara",
              l("Emma", "Eva"),
              "Hugo",
              "Luna",
              "Dani",
              "Alba",
              "Sofía",
              l("Sam", "Javi"),
              "Noa",
              l("Mia", "Irene"),
              "Pablo",
              "Vera",
              "Clara",
              "David",
              "Elena",
              l("Tom", "Raúl"),
              l("Ari", "Ana"),
              l("Eric", "Diego"),
              "Olivia",
            ],
            [
              [l("Kayak rental", "Alquiler de kayaks"), 80, 1, 5, [2, 3, 4, 5, 6, 10, 17, 21]],
              [l("Lakeside lodge", "Casa junto al lago"), 480, 1, 24],
            ],
          ),
        ];

        for (const item of fixtures) item.party.currency = es ? "EUR" : "USD";
        await page.clock.setFixedTime(day);
        const parties = await harness.seedParties(fixtures);
        const { partyId } = parties[0];
        await harness.seedPartyList({
          username: me,
          locale: lang,
          openLastPartyOnLaunch: false,
          parties: Object.fromEntries(parties.map((p) => [p.partyId, true])),
          participantInParties: Object.fromEntries(parties.map((p) => [p.partyId, "p0"])),
          lastUsedAt: Object.fromEntries(
            parties.map((p, i) => [p.partyId, day.getTime() - i * 86400000]),
          ),
        });
        const screen = activeScreen(page);
        const title = fixtures[0].expenses[0].name;
        const party = new PartyPage(page);
        await harness.gotoParty(partyId);
        await expect(party.expenseRow(title)).toBeVisible();
        await save("expenses");
        await screen.getByRole("button", { name: l("Menu", "Menú"), exact: true }).tap();
        await expect(activeMenu(page)).toBeVisible();

        await activeMenu(page)
          .getByRole("menuitem", { name: /Stats|Estadísticas/ })
          .tap();
        await expect(screen.getByRole("listitem").first()).toContainText("%");
        await save("stats");
        await harness.gotoParty(partyId, "balances");
        await expect(screen.getByRole("heading", { name: /^Balances?$/ })).toBeVisible();
        await expect(screen.getByText(/40[,.]00/).first()).toBeVisible();
        await save("balances");
        await harness.gotoHome();

        for (const g of fixtures) await new HomePage(page).expectPartyVisible(g.party.name);
        await save("home");
        await harness.gotoParty(partyId);
        await party.openExpenseInLog(title);
        const edit = screen.getByRole("link", { name: l("Edit", "Editar"), exact: true });
        await expect(edit).toBeVisible();
        await save("detail");
        await edit.tap();
        await waitForStackSettled(page);
        await expect(screen.getByLabel(l("Title", "Título"), { exact: true })).toHaveValue(title);

        await screen
          .getByText(l("Max", "Pablo"), { exact: true })
          .last()
          .evaluate((el) => el.scrollIntoView({ block: "center" }));
        await expect(
          screen.getByRole("button", { name: es ? /EUR/ : /USD/ }).first(),
        ).toBeVisible();
        await save("editor");
      });
    });
  }
