// tests/e2e/investments/screens.spec.ts — the pages of Investments at 1440 and 375 px, for the design
// check of a change (`ledgerly-env e2e-preview investments/screens.spec.ts --output=docs/<dir>`).
// Screen-check users only, which no test writes: `portfolio` (a manual portfolio and a service kept by
// value), `plans` (basket plans) and `admin` (Admin › Server).
import { type Page, test } from "@playwright/test";
import { settled } from "../_shared/a11y";
import { sessionState } from "../_shared/env";

const WIDTHS = [1440, 375] as const;

async function shoot(page: Page, name: string): Promise<void> {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    await settled(page);
    await page.screenshot({ path: test.info().outputPath(`${name}-${width}.png`), fullPage: true });
  }
}

/** The address of a service of the Investments home, by its name. */
async function serviceHref(page: Page, name: string): Promise<string> {
  await page.goto("/investments");
  const link = page.getByRole("link", { name, exact: true }).filter({ visible: true }).first();
  return (await link.getAttribute("href"))!;
}

test.describe("screens", () => {
  test.describe("portfolio", () => {
    test.use({ storageState: sessionState("portfolio") });

    test("the home, a manual portfolio's tabs, a service kept by value and «Add investment»", async ({
      page,
    }) => {
      await page.goto("/investments");
      await shoot(page, "home");
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole("button", { name: "Add investment" }).first().click();
      await shoot(page, "add-investment");
      await page.keyboard.press("Escape");

      const broker = await serviceHref(page, "Broker");
      for (const tab of ["", "/positions", "/activity", "/connection"]) {
        await page.goto(`${broker}${tab}`);
        await shoot(page, `broker${tab.replace("/", "-") || "-overview"}`);
      }
      const titoli = await serviceHref(page, "Titoli");
      await page.goto(titoli);
      await shoot(page, "titoli-overview");
      await page.goto(`${titoli}/connection`);
      await shoot(page, "titoli-connection");
    });
  });

  test.describe("plans", () => {
    test.use({ storageState: sessionState("plans") });

    test("the plans of a portfolio", async ({ page }) => {
      await page.goto(`${await serviceHref(page, "Piani")}/plans`);
      await shoot(page, "plans");
    });
  });

  test.describe("admin", () => {
    test.use({ storageState: sessionState("admin") });

    test("Admin › Server", async ({ page }) => {
      await page.goto("/settings/server");
      await shoot(page, "admin-server");
    });
  });
});
