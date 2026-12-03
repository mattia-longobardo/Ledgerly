// tests/e2e/investments/plans.spec.ts — the basket purchase plans of a manual portfolio
// (docs/design/investments-plans-whole-shares.md §7, §8.2): one test per state of the screen. The
// figures are the server's: the proposal of the seed is example 1, run 1 of the design, the skipped
// line example 2; a correction asks the server's preview; a discard passes the whole budget on (D2);
// fees are outside the amount (D1). The client computes none of them.
import { expect, type Locator, type Page, test } from "@playwright/test";
import { settled } from "../_shared/a11y";
import { sessionState } from "../_shared/env";

// Its own user (scripts/seed-e2e/investments.ts, seedPlans): «Piani», «Altri piani», «Senza liquidità»,
// «Vuoto».
test.use({ storageState: sessionState("plansJourney") });
test.describe.configure({ mode: "serial" });

/** An amount as the screens write it, in either separator. */
const money = (amount: string) => new RegExp(amount.replace(".", "[.,]"));

async function openPlans(page: Page, portfolio: string): Promise<void> {
  await page.goto("/investments");
  const link = page.getByRole("link", { name: portfolio, exact: true }).filter({ visible: true }).first();
  await page.goto(`${await link.getAttribute("href")}/plans`);
  await expect(page.getByRole("heading", { name: portfolio, level: 1 })).toBeVisible();
}

/** The card of the plan chosen (plans UX §3, direction A: one plan at a time). */
const planCard = (page: Page): Locator => page.getByTestId("plan-card");

/** The pill of a plan in the picker. */
const pill = (page: Page, name: string): Locator =>
  page.getByRole("group", { name: "Plans" }).getByRole("link", { name: new RegExp(`^${name}`) });

/** «Confirm 2 purchases»: the dialog's submit, whatever the count. */
const CONFIRM = /^Confirm \d+ purchases?$/;

/** The executions shown: the table's rows at this width. */
const runs = (page: Page): Locator => page.getByTestId("plan-run").filter({ visible: true });

async function choosePlan(page: Page, name: string): Promise<void> {
  await expect(planCard(page)).toBeVisible();
  // A portfolio with one plan shows no picker: its card is the plan.
  if ((await page.getByRole("group", { name: "Plans" }).count()) > 0) {
    await pill(page, name).click();
    await expect(pill(page, name)).toHaveAttribute("aria-current", "true");
  }
  await expect(planCard(page).getByRole("heading", { name, exact: true })).toBeVisible();
}

/** «Review» of the plan's open proposal, and its dialog once the server's preview answered. */
async function review(page: Page, plan: string): Promise<Locator> {
  await choosePlan(page, plan);
  await runs(page)
    .first()
    .getByRole("button", { name: /^Review and confirm the execution of/ })
    .click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`^Review the proposal of .* · ${plan}$`) });
  await expect(dialog.getByTestId("review-carry")).not.toContainText("…");
  return dialog;
}

const shares = (dialog: Locator, name: string) => dialog.getByLabel(`Shares of ${name}`);

/** Picks an instrument of the registry in the plan's form and adds it to the basket. */
async function addInstrument(dialog: Locator, isin: string): Promise<void> {
  await dialog.getByRole("searchbox", { name: "Instrument" }).fill(isin);
  await dialog.getByTestId("instrument-hit").first().click();
  await dialog.getByRole("button", { name: "Add instrument" }).click();
}

test("empty: a portfolio with no plan says so, and «New plan» opens the form", async ({ page }) => {
  await openPlans(page, "Vuoto");
  await expect(page.getByText("No purchase plan yet")).toBeVisible();
  await page.getByRole("button", { name: "New plan" }).first().click();
  await expect(page.getByRole("dialog", { name: "New purchase plan · Vuoto" })).toBeVisible();
});

test("form error: percentages of 60 and 30 are refused with the sum's message", async ({ page }) => {
  await openPlans(page, "Piani");
  await page.getByRole("button", { name: "New plan" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New purchase plan · Piani" });
  await dialog.getByLabel("Name").fill("Piano sbagliato");
  await dialog.getByLabel("Amount of each execution").fill("100");
  await addInstrument(dialog, "XXE2EPLAN015");
  await addInstrument(dialog, "XXE2EPLAN023");
  await dialog.getByLabel("Percentage of Alfa World ETF").fill("60");
  await dialog.getByLabel("Percentage of Beta Bond ETF").fill("30");
  await dialog.getByLabel("Day of the month").fill("10");
  await expect(dialog.getByTestId("weights-sum")).toContainText("Total 90 %");
  await dialog.getByRole("button", { name: "Create plan" }).click();
  await expect(dialog.getByRole("alert")).toContainText("The percentages must make 100 %");
  await expect(dialog).toBeVisible();
});

test("active plan: a plan of 2 instruments shows its percentages, amount, cadence and next date", async ({
  page,
}) => {
  await openPlans(page, "Piani");
  await page.getByRole("button", { name: "New plan" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New purchase plan · Piani" });
  await dialog.getByLabel("Name").fill("PAC mensile");
  await dialog.getByLabel("Amount of each execution").fill("150");
  await addInstrument(dialog, "XXE2EPLAN015");
  await addInstrument(dialog, "XXE2EPLAN023");
  await dialog.getByLabel("Percentage of Alfa World ETF").fill("60");
  await dialog.getByLabel("Percentage of Beta Bond ETF").fill("40");
  await dialog.getByLabel("Day of the month").fill("10");
  await dialog.getByRole("button", { name: "Create plan" }).click();
  await expect(dialog).toBeHidden();
  await choosePlan(page, "PAC mensile");
  const card = planCard(page);
  await expect(card.getByTestId("plan-instrument").filter({ hasText: "Alfa World ETF" })).toContainText(
    "60 %",
  );
  await expect(card.getByTestId("plan-instrument").filter({ hasText: "Beta Bond ETF" })).toContainText(
    "40 %",
  );
  await expect(card).toContainText(money("150.00"));
  await expect(card).toContainText("every month on day 10");
  await expect(card).toContainText(/Next execution\s*\d{1,2} \w{3} \d{4}/);
});

test("to complete: «To do» opens the converted plan, and its amount saved clears the warning", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "A purchase plan has no amount yet. Type it." }).click();
  await expect(page).toHaveURL(/\/investments\/[0-9a-f-]+\/plans/);
  // The pill says the plan waits for its amount; one plan at a time, it is opened from there.
  await expect(pill(page, "Convertito")).toHaveAccessibleName(/Amount to type/);
  await choosePlan(page, "Convertito");
  const card = planCard(page);
  await expect(card.getByRole("heading", { name: "Convertito", exact: true })).toBeVisible();
  await expect(card.getByTestId("plan-banner")).toContainText("Amount to type");
  await card.getByRole("button", { name: "Set the amount of Convertito" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Convertito" });
  await dialog.getByLabel("Amount of each execution").fill("50");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(card).not.toContainText("Amount to type");
  await expect(card).toContainText(money("50.00"));
});

test("proposal: the shares and the carry are the design's example 1, run 1; a share too dear is skipped", async ({
  page,
}) => {
  await openPlans(page, "Piani");
  // The pill says what waits: «1 to confirm», not by colour only.
  await expect(pill(page, "Tre ETF")).toHaveAccessibleName(/to confirm/);
  let dialog = await review(page, "Tre ETF");
  await expect(shares(dialog, "Alfa World ETF")).toHaveValue("2");
  await expect(shares(dialog, "Beta Bond ETF")).toHaveValue("3");
  await expect(shares(dialog, "Gamma Gold ETC")).toHaveValue("4");
  await expect(dialog.getByTestId("review-budget")).toContainText(money("200.00"));
  await expect(dialog.getByTestId("review-spentTotal")).toContainText(money("175.25"));
  await expect(dialog.getByTestId("review-carry")).toContainText(money("24.75"));
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Example 2, run 1: Epsilon's 30 € buy no share at 38 €.
  dialog = await review(page, "Due ETF");
  const epsilon = dialog.getByTestId("review-line").filter({ hasText: "Epsilon EM ETF" });
  await expect(epsilon).toContainText("Skipped: one share costs more than its part");
  await expect(shares(dialog, "Delta Europe ETF")).toHaveValue("1");
  await expect(shares(dialog, "Epsilon EM ETF")).toHaveValue("0");
  await expect(dialog.getByTestId("review-carry")).toContainText(money("45.00"));
});

test("modify: a price typed gives the shares and the carry of the server's preview", async ({ page }) => {
  await openPlans(page, "Piani");
  const dialog = await review(page, "Tre ETF");
  await dialog.getByLabel("Unit price of Alfa World ETF").fill("30");
  // 100 € at 30 €: 3 shares, 90 €; the others stay as proposed.
  await expect(shares(dialog, "Alfa World ETF")).toHaveValue("3");
  await expect(dialog.getByTestId("review-spentTotal")).toContainText(money("182.65"));
  await expect(dialog.getByTestId("review-carry")).toContainText(money("17.35"));
});

test("whole shares: a fraction stays on its field and blocks «Confirm»", async ({ page }) => {
  await openPlans(page, "Piani");
  const dialog = await review(page, "Tre ETF");
  const field = shares(dialog, "Alfa World ETF");
  await field.fill("2,5");
  await expect(dialog.getByText("Shares are whole: type a number with no decimals.")).toBeVisible();
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByRole("button", { name: CONFIRM })).toBeDisabled();
  await field.fill("2");
  await expect(dialog.getByRole("button", { name: CONFIRM })).toBeEnabled();
});

test("skipped line: a line confirmed with 0 shares buys nothing and says so", async ({ page }) => {
  await openPlans(page, "Piani");
  const dialog = await review(page, "Due ETF");
  // Epsilon at 30 €: 1 share of its 30 €; Delta confirmed with none. 70 € to the next.
  await dialog.getByLabel("Unit price of Epsilon EM ETF").fill("30");
  await expect(shares(dialog, "Epsilon EM ETF")).toHaveValue("1");
  // A fee typed on Delta, then 0 shares: the line buys nothing, so its fee is off and not sent.
  const fee = dialog.getByLabel("Fee of Delta Europe ETF");
  await fee.fill("2");
  await shares(dialog, "Delta Europe ETF").fill("0");
  await expect(fee).toBeDisabled();
  await expect(fee).toHaveValue("");
  await expect(dialog.getByText("No fee: 0 shares.")).toBeVisible();
  await expect(dialog.getByTestId("review-carry")).toContainText(money("70.00"));
  await dialog.getByRole("button", { name: CONFIRM }).click();
  await expect(dialog).toBeHidden();
  const run = runs(page).first();
  await expect(run).toHaveAttribute("data-state", "recorded");
  await expect(run).toContainText("Delta Europe ETF: Not bought: confirmed with 0 shares");
  await expect(run.getByTestId("run-carry").filter({ visible: true })).toContainText(money("70.00"));
});

test("price missing: the line to type buys nothing until its price is there; with shares and no price «Confirm» waits; another plan waits", async ({
  page,
}) => {
  await openPlans(page, "Piani");
  const dialog = await review(page, "Prezzo mancante");
  const zeta = dialog.getByTestId("review-line").filter({ hasText: "Zeta Small Cap ETF" });
  await expect(zeta).toContainText("Price to type");
  const confirm = dialog.getByRole("button", { name: CONFIRM });
  // 0 shares and no price: the line buys nothing, and needs no price (PERS-720).
  await expect(shares(dialog, "Zeta Small Cap ETF")).toHaveValue("0");
  await expect(confirm).toBeEnabled();
  await dialog.getByLabel("Unit price of Zeta Small Cap ETF").fill("20");
  await expect(shares(dialog, "Zeta Small Cap ETF")).toHaveValue("2");
  await expect(confirm).toBeEnabled();
  await dialog.getByLabel("Unit price of Zeta Small Cap ETF").fill("");
  await expect(shares(dialog, "Zeta Small Cap ETF")).toHaveValue("0");
  await shares(dialog, "Zeta Small Cap ETF").fill("1");
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByTestId("review-blocked")).toContainText(
    "Type the price of every line with shares to confirm, or set its shares to 0.",
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await choosePlan(page, "In attesa");
  await expect(runs(page).first()).toHaveAttribute("data-state", "waiting_price");
  await expect(runs(page).first()).toContainText("Prices not available yet: new try tomorrow.");
});

test("no price, 0 shares: «Confirm» buys the line priced, and the other's part goes to the next", async ({
  page,
}) => {
  await openPlans(page, "Altri piani");
  const dialog = await review(page, "Senza prezzo");
  await expect(dialog.getByTestId("review-line").filter({ hasText: "Zeta Small Cap ETF" })).toContainText(
    "Price to type",
  );
  // Alfa's 50 € buy 1 share at 41,30 €: 58,70 € to the next.
  await expect(dialog.getByTestId("review-carry")).toContainText(money("58.70"));
  await dialog.getByRole("button", { name: CONFIRM }).click();
  await expect(dialog).toBeHidden();
  const run = runs(page).first();
  await expect(run).toHaveAttribute("data-state", "recorded");
  await expect(run.getByTestId("run-carry").filter({ visible: true })).toContainText(money("58.70"));
});

test("debit of a basket: the bank movement of a recorded execution is found, and «Link» links it", async ({
  page,
}) => {
  await openPlans(page, "Altri piani");
  await choosePlan(page, "Con addebito");
  const run = runs(page).first();
  await expect(run).toHaveAttribute("data-state", "recorded");
  await expect(run.getByTestId("run-debit")).toContainText(/Found.* · .*176[.,]35/);
  await expect(run.getByTestId("run-debit")).toHaveAttribute("title", "BROKER PIANO");
  await run.getByRole("button", { name: /^Link the transaction of the execution of/ }).click();
  const question = page.getByRole("dialog", { name: "Link the bank transaction?" });
  await expect(question).toContainText(money("176.35"));
  await question.getByRole("button", { name: "Link", exact: true }).click();
  await expect(question).toBeHidden();
  await expect(run.getByTestId("run-debit")).toContainText(/Linked.* · .*176[.,]35/);
  await expect(run.getByRole("button", { name: /^Link the transaction of/ })).toHaveCount(0);
});

test("cash error: with no cash «Confirm» is refused, says how the money comes in, and writes nothing", async ({
  page,
}) => {
  await openPlans(page, "Senza liquidità");
  const dialog = await review(page, "Senza cassa");
  await dialog.getByRole("button", { name: CONFIRM }).click();
  await expect(dialog.getByRole("alert").filter({ hasText: "Not enough cash on that day" })).toBeVisible();
  // No deposit to type (PERS-815): the money comes from the transfers of the debit account.
  await expect(dialog.getByRole("button", { name: "Record a deposit" })).toHaveCount(0);
  await expect(dialog.getByTestId("review-no-cash")).toContainText("Record or sync the transfer");
  await page.keyboard.press("Escape");
  await expect(runs(page).first()).toHaveAttribute("data-state", "proposed");
  await page.getByRole("link", { name: "Activity", exact: true }).click();
  await expect(page.getByText("Alfa World ETF")).toHaveCount(0);
});

test("confirmed: «Confirm» records two purchases, shown in Activity, and the plan shows its carry", async ({
  page,
}) => {
  await openPlans(page, "Piani");
  const dialog = await review(page, "Da confermare");
  // 100 € each: 2 × 41,30 and 5 × 18,75 = 176,35 €; 23,65 € to the next.
  await expect(dialog.getByTestId("review-carry")).toContainText(money("23.65"));
  await dialog.getByRole("button", { name: CONFIRM }).click();
  await expect(dialog).toBeHidden();
  const run = runs(page).first();
  await expect(run).toHaveAttribute("data-state", "recorded");
  await expect(run).toContainText("Recorded");
  await expect(run.getByTestId("run-carry").filter({ visible: true })).toContainText(money("23.65"));
  await expect(planCard(page)).toContainText(money("23.65"));

  await run.getByRole("link", { name: "See the operations in Activity" }).click();
  const bought = page
    .locator('[data-testid="activity-row"], [data-testid="activity-item"]')
    .filter({ visible: true });
  await expect(bought.filter({ hasText: "Alfa World ETF" })).toHaveCount(1);
  await expect(bought.filter({ hasText: "Beta Bond ETF" })).toHaveCount(1);
});

test("discarded: «Discard» closes the execution and passes its whole budget on", async ({ page }) => {
  await openPlans(page, "Piani");
  await choosePlan(page, "Prezzo mancante");
  const run = runs(page).first();
  await run.getByRole("button", { name: /^Discard the execution of/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard", exact: true }).click();
  await expect(run).toHaveAttribute("data-state", "skipped");
  await expect(run).toContainText("Discarded");
  await expect(run.getByTestId("run-carry").filter({ visible: true })).toContainText(money("100.00"));
});

test.describe("below md", () => {
  test.use({ viewport: { width: 400, height: 860 } });

  test("the plans are pills, the executions a list with the same commands", async ({ page }) => {
    await openPlans(page, "Piani");
    await choosePlan(page, "Tre ETF");
    await expect(planCard(page).getByRole("button", { name: "Commands of Tre ETF" })).toBeVisible();
    await expect(page.getByTestId("plan-runs-table")).toBeHidden();
    const list = page.getByTestId("plan-runs-list");
    await expect(list).toBeVisible();
    await expect(list.getByRole("button", { name: /^Review and confirm the execution of/ })).toBeVisible();
  });
});

// PERS-834: an old plan is archived (hidden by default, «Archived (n)» shows it) or deleted, asked
// first; a plan with a confirmed execution is refused and keeps its purchases. Last: it deletes a plan.
test("archives a plan, shows it again, restores it, and deletes only a plan with nothing confirmed", async ({
  page,
}) => {
  const command = async (plan: string, item: string) => {
    await choosePlan(page, plan);
    await planCard(page)
      .getByRole("button", { name: `Commands of ${plan}` })
      .click();
    await page.getByRole("menuitem", { name: item, exact: true }).click();
  };
  await openPlans(page, "Altri piani");
  await command("Senza prezzo", "Archive plan");
  await expect(page.getByText("Plan archived")).toBeVisible();
  await expect(pill(page, "Senza prezzo")).toHaveCount(0);
  await page.getByRole("link", { name: "Archived (1)" }).click();
  await expect(page.getByRole("link", { name: "Hide archived" })).toBeVisible();
  await command("Senza prezzo", "Restore plan");
  await expect(page.getByText("Plan restored")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Archived/ })).toHaveCount(0);

  await command("Con addebito", "Delete plan");
  await page.getByRole("dialog").getByRole("button", { name: "Delete plan" }).click();
  // The refusal is said twice, on the dialog and in a toast.
  await expect(
    page.getByText("This plan has a confirmed execution: archive it instead.").first(),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(planCard(page).getByRole("heading", { name: "Con addebito" })).toBeVisible();

  // «Senza cassa» only has a proposal, refused for its cash: nothing confirmed, so it goes.
  await openPlans(page, "Senza liquidità");
  await command("Senza cassa", "Delete plan");
  await page.getByRole("dialog").getByRole("button", { name: "Delete plan" }).click();
  await expect(page.getByText("Plan deleted")).toBeVisible();
  await expect(page.getByText("No purchase plan yet")).toBeVisible();
});

// Screens of the redesign (plans UX §3, direction A) on the screen-check user, which no test writes:
// the plan chosen with a proposal to confirm, one waiting for its price, and a portfolio with no plan.
test.describe("screens", () => {
  test.use({ storageState: sessionState("plans") });

  test("the plans at 1440 and 375 px, with an execution to confirm, a price missing and no plan", async ({
    page,
  }) => {
    const shot = async (name: string) => {
      await settled(page);
      await page.screenshot({ path: test.info().outputPath(`${name}.png`), fullPage: true });
    };
    await openPlans(page, "Piani");
    await choosePlan(page, "Tre ETF");
    await shot("plans-1440");
    await page.setViewportSize({ width: 375, height: 812 });
    await shot("plans-375");
    await page.setViewportSize({ width: 1440, height: 900 });
    await choosePlan(page, "In attesa");
    await expect(runs(page).first()).toHaveAttribute("data-state", "waiting_price");
    await shot("price-missing-1440");
    await openPlans(page, "Vuoto");
    await expect(page.getByText("No purchase plan yet")).toBeVisible();
    await shot("empty-1440");
  });
});
