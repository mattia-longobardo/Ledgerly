// tests/e2e/investments/legs.spec.ts — a manual portfolio's money in (PERS-815) at 1440 px: no deposit
// to type in «Record operation»; the giroconto from «Conto corrente» is its leg on the portfolio's
// account, which the Activity lists among the account's movements and counts as a deposit.
import { expect, type Page, test } from "@playwright/test";
import { settled } from "../_shared/a11y";
import { sessionState } from "../_shared/env";

// Its own user: «Broker» and «Conto corrente», a manual account with a giroconto of 1.000 € to
// «Broker» today (scripts/seed-e2e/investments.ts, `seedLegs`).
test.use({ storageState: sessionState("legs") });

async function shot(page: Page, name: string) {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

test("the account's giroconto is the portfolio's deposit; none is typed in the module", async ({ page }) => {
  await page.goto("/investments");
  await page
    .getByRole("link", { name: /^Broker$/ })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: "Broker", level: 1 })).toBeVisible();

  await test.step("«Record operation» offers no deposit and no withdrawal", async () => {
    await page.getByRole("button", { name: "Record operation" }).click();
    const dialog = page.getByRole("dialog", { name: "Record operation · Broker" });
    // The form loads when it opens: its select first, then its options.
    await expect(dialog.getByLabel("Type")).toBeVisible();
    const kinds = await dialog
      .getByLabel("Type")
      .locator("option")
      .evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value));
    expect(kinds).toEqual(["buy", "sell", "income"]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  await test.step("the Activity lists the account's movement and counts it as a deposit", async () => {
    await page
      .getByRole("navigation", { name: "Sections of the service" })
      .getByRole("link", { name: "Activity" })
      .click();
    const movements = page.getByTestId("manual-activity");
    await expect(movements.getByTestId("activity-item")).toHaveCount(1);
    await expect(movements.getByTestId("activity-item")).toContainText("1.000,00");
    await settled(page);
    await shot(page, "1-account-movements");
  });
});
