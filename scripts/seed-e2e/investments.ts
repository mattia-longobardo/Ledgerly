// scripts/seed-e2e/investments.ts — the users and the data of the flow `investments` (tests/e2e/investments/).
import {
  createAccount,
  rebuildDerivedBalances,
  saveBalanceEntry,
  saveProviderBalance,
} from "@domain/modules/accounts/service";
import { createManualTransaction } from "@domain/modules/transactions";
import { refreshPrices, searchInstruments } from "@domain/modules/instruments";
import {
  addAsset,
  confirmBasketRun,
  createBasketPlan,
  createManualService,
  createPortfolioWithAccount,
  PRICE_SCALE,
  listRuns,
  QUANTITY_SCALE,
  recordOperation,
  runDuePlans,
} from "@domain/modules/investments";
import { and, eq, inArray, isNotNull, notInArray } from "drizzle-orm";
import { instrumentListings, instrumentPrices, instruments } from "@domain/modules/instruments/schema";
import { investmentAssets, investmentPlanRuns, investmentPlans } from "@domain/modules/investments/schema";
import { getDb } from "@domain/platform/db/client";
import { pricesPlugin } from "@domain/platform/plugins";
import { parseDecimal } from "@domain/shared/money";
import { connectInvestmentProvider, setSourcesForTests } from "@domain/modules/investments/sync";
import { upsertFromProvider } from "@domain/modules/transactions/service";
import { type Ctx } from "@domain/platform/context";
import { addDays, dayOfWeek, today } from "@domain/shared/dates";
import { listConnections, saveSchedule } from "@domain/platform/integrations/service";
import { USERS } from "../../tests/e2e/_shared/env";
import { contextOf, syncedAccount, walletMovement } from "./common";
import { WALLET_PROVIDER } from "../../test/fixtures/providers";
import { accountMovement, typedFlow } from "../../test/investments";

/**
 * Investments (PERS-342): no service yet — the journey adds two from Accounts — a manual investment
 * account, Directa, worth 8.000 € yesterday, and an investment account Wallet reads, Fineco, at zero
 * yesterday, that took 8.000 € in today and holds them. Investments creates no account of its own.
 */
export async function seedInvestments(): Promise<void> {
  const ctx = await contextOf(USERS.investments.email);
  const on = today(ctx.timeZone);
  const account = await syncedAccount(ctx, "e2e-investments-1", "ING Conto Arancio");
  await saveBalanceEntry(ctx, account, { on, cents: 500_000n });
  const directa = await createAccount(ctx, { name: "Directa", type: "investment", currency: "EUR" });
  await saveBalanceEntry(ctx, directa.id, { on: addDays(on, -1), cents: 800_000n });
  const fineco = await syncedAccount(ctx, "e2e-investments-2", "Fineco", "investment");
  await saveProviderBalance(ctx, fineco, { on: addDays(on, -1), cents: 0n });
  await upsertFromProvider(
    ctx,
    fineco,
    [walletMovement("e2e-investments-tx-3", on, 800_000n, "MARIO ROSSI", null)],
    { provider: WALLET_PROVIDER },
  );
  await saveProviderBalance(ctx, fineco, { on, cents: 800_000n });
}

/**
 * A connected eToro service (docs/design/investments.md §3.3) for the screens of phase 3: the
 * connection is made through `connectInvestmentProvider` with a stand-in for eToro, so nothing is
 * sent anywhere, and its schedule is manual, so the dispatcher never tries the made-up key.
 */
export async function seedEtoro(ctx: Ctx, on: string): Promise<void> {
  const asset = (symbol: string, name: string, kind: "stock" | "etf") => ({
    externalId: `instrument:${symbol}`,
    class: kind,
    name,
    symbol,
    currency: "USD",
  });
  const now = new Date();
  setSourcesForTests(() => ({
    verifyReadOnly: async () => ({
      result: "read-only",
      permissions: { "etoro-public:trade.real:read": true, "etoro-public:money.balance:read": true },
      ipRestricted: null,
      externalAccountId: "900001",
    }),
    fetchHoldings: async () => ({
      observedAt: now,
      externalAccountId: "900001",
      totalCents: 512_345n,
      cashCents: 12_345n,
      positions: [
        {
          asset: asset("AAPL", "Apple", "stock"),
          product: "trading",
          quantity: "10",
          price: "230.5",
          priceCurrency: "USD",
          priceSource: "etoro",
          valueCents: 230_500n,
          // What it invested (U4): the Positions tab measures its unrealized from it.
          costCents: 200_000n,
        },
        {
          asset: asset("VOO", "Vanguard S&P 500 ETF", "etf"),
          product: "copy",
          quantity: "0.5",
          price: "540",
          priceCurrency: "USD",
          priceSource: "etoro",
          valueCents: 269_500n,
          costCents: 250_000n,
        },
      ],
      scopes: [
        { product: "cash", complete: true },
        { product: "copy", complete: true },
        { product: "trading", complete: true },
      ],
      empty: false,
      complete: true,
    }),
    fetchFlows: async () => ({
      events: [
        // A trade opened and closed (E4): the closed positions of the Positions tab (U4).
        ...(
          [
            ["open", -30, "buy", "200", "400"],
            ["close", -10, "close", "250", "500"],
          ] as const
        ).map(([side, days, kind, unitPrice, nativeAmount]) => ({
          externalId: `trade:e2e-7:${side}`,
          occurredAt: new Date(`${addDays(on, days)}T15:00:00Z`),
          note: null,
          legs: [
            {
              leg: "base" as const,
              kind,
              asset: asset("TSLA", "Tesla", "stock"),
              product: "trading",
              quantity: "2",
              unitPrice,
              priceCurrency: "USD",
              nativeAmount,
              nativeCurrency: "USD",
            },
          ],
        })),
        {
          externalId: "cash:e2e-1",
          occurredAt: new Date(`${addDays(on, -5)}T09:00:00Z`),
          note: null,
          legs: [
            {
              leg: "main",
              kind: "deposit",
              asset: null,
              product: null,
              quantity: null,
              unitPrice: null,
              priceCurrency: null,
              nativeAmount: "5000",
              nativeCurrency: "USD",
            },
          ],
        },
      ],
      coverage: [
        {
          stream: "trades",
          fromAt: new Date("2020-01-01T00:00:00Z"),
          toAt: now,
          status: "complete",
          reason: null,
        },
        // As `flowsCoverage` writes them (PERS-145): complete from the start of the 12 months.
        {
          stream: "deposits",
          fromAt: new Date("2020-01-01T00:00:00Z"),
          toAt: new Date(`${addDays(on, -360)}T00:00:00Z`),
          status: "partial",
          reason: "before_first_movement",
        },
        {
          stream: "deposits",
          fromAt: new Date(`${addDays(on, -360)}T00:00:00Z`),
          toAt: now,
          status: "complete",
          reason: null,
        },
      ],
    }),
    // The 12 months eToro gives (PERS-145): its first day is the service's cut-off, so the trade
    // of a month ago is inside them.
    fetchHistory: async () => ({
      points: [
        { on: addDays(on, -360), totalCents: 0n },
        { on: addDays(on, -2), totalCents: 500_000n },
        { on: addDays(on, -1), totalCents: 505_000n },
      ],
      coverage: [
        {
          stream: "balance_history",
          fromAt: new Date("2020-01-01T00:00:00Z"),
          toAt: new Date(`${addDays(on, -360)}T00:00:00Z`),
          status: "gap",
          reason: "api_limit_12m",
        },
        {
          stream: "balance_history",
          fromAt: new Date(`${addDays(on, -360)}T00:00:00Z`),
          toAt: now,
          status: "complete",
          reason: null,
        },
      ],
    }),
  }));
  try {
    await connectInvestmentProvider(
      ctx,
      "etoro",
      { api_key: "e2e-not-a-key-0001", user_key: "e2e-not-a-key-0002" },
      // Investments creates no account (PERS-342): the empty one takes the 12 months of history.
      {
        kind: "existing",
        accountId: (await createAccount(ctx, { name: "eToro", type: "investment", currency: "USD" })).id,
      },
    );
  } finally {
    setSourcesForTests(null);
  }
  const etoro = (await listConnections(ctx)).find((one) => one.provider === "etoro");
  if (!etoro) throw new Error("e2e: the eToro connection is missing");
  await saveSchedule(ctx, etoro.id, { rules: [] });
}

/**
 * A connected Binance service (docs/design/investments.md §3.2) for the screens of phase 4: a
 * stand-in for the exchange, as for eToro, with a wallet the adapter does not read (B4), the
 * streams of D18 and the 24-month gap (D11), and a manual schedule.
 */
export async function seedBinance(ctx: Ctx, on: string): Promise<void> {
  const coin = (symbol: string, name: string, kind: "crypto" | "stablecoin" = "crypto") => ({
    externalId: symbol,
    class: kind,
    name,
    symbol,
    currency: kind === "stablecoin" ? "USD" : "EUR",
  });
  const now = new Date();
  const from = new Date(now.getTime() - 730 * 86_400_000);
  const at = (days: number) => new Date(`${addDays(on, -days)}T10:00:00Z`);
  const streams = [
    "deposits",
    "withdrawals",
    "fiat_orders",
    "fiat_payments",
    "convert",
    "dividends",
    "trades",
  ];
  setSourcesForTests(() => ({
    verifyReadOnly: async () => ({
      result: "read-only",
      permissions: { enableReading: true, enableWithdrawals: false, enableSpotAndMarginTrading: false },
      ipRestricted: true,
      externalAccountId: null,
    }),
    fetchHoldings: async () => ({
      observedAt: now,
      externalAccountId: "900032",
      totalCents: 2_250_000n,
      cashCents: 0n,
      positions: [
        {
          asset: coin("BTC", "Bitcoin"),
          product: "spot",
          quantity: "0.0125",
          price: "95000",
          priceCurrency: "EUR",
          priceSource: "binance:BTC/EUR",
          valueCents: 118_750n,
        },
        {
          asset: coin("ETH", "Ethereum"),
          product: "earn",
          quantity: "0.4",
          price: "2100",
          priceCurrency: "EUR",
          priceSource: "binance:ETH/EUR",
          valueCents: 84_000n,
        },
        {
          asset: coin("USDT", "Tether", "stablecoin"),
          product: "funding",
          quantity: "250",
          price: "0.8969",
          priceCurrency: "EUR",
          priceSource: "binance:EUR/USDT",
          valueCents: 22_250n,
        },
      ],
      scopes: [
        { product: "spot", complete: true },
        { product: "funding", complete: true },
        { product: "earn", complete: true },
        { product: "other:cross-margin", complete: false },
      ],
      empty: false,
      complete: false,
    }),
    fetchFlows: async () => ({
      events: [
        {
          externalId: "fiat:e2e-1",
          occurredAt: at(40),
          note: "SEPA",
          legs: [
            {
              leg: "main",
              kind: "deposit",
              asset: null,
              product: null,
              quantity: null,
              unitPrice: null,
              priceCurrency: null,
              nativeAmount: "900",
              nativeCurrency: "EUR",
            },
          ],
        },
        {
          externalId: "trade:ETHEUR:e2e-2",
          occurredAt: at(30),
          note: null,
          legs: [
            {
              leg: "base",
              kind: "buy",
              asset: coin("ETH", "Ethereum"),
              product: "spot",
              quantity: "0.4",
              unitPrice: "2000",
              priceCurrency: "EUR",
              nativeAmount: "800",
              nativeCurrency: "EUR",
            },
          ],
        },
        {
          externalId: "deposit:e2e-3",
          occurredAt: at(20),
          note: null,
          legs: [
            {
              leg: "main",
              kind: "deposit",
              asset: coin("BTC", "Bitcoin"),
              product: "spot",
              quantity: "0.0125",
              unitPrice: null,
              priceCurrency: null,
              nativeAmount: "0.0125",
              nativeCurrency: "BTC",
              fxRate: "92000",
              fxSource: `exchange:BTC/EUR@${addDays(on, -20)}`,
            },
          ],
        },
        {
          externalId: "deposit:e2e-4",
          occurredAt: at(10),
          note: null,
          legs: [
            {
              leg: "main",
              kind: "deposit",
              asset: coin("USDT", "Tether", "stablecoin"),
              product: "spot",
              quantity: "250",
              unitPrice: null,
              priceCurrency: null,
              nativeAmount: "250",
              nativeCurrency: "USDT",
              fxRate: "0.9",
              fxSource: `exchange:EUR/USDT@${addDays(on, -10)}`,
            },
          ],
        },
      ],
      coverage: streams.flatMap((stream) => [
        {
          stream,
          fromAt: new Date("2017-07-14T00:00:00Z"),
          toAt: from,
          status: "gap" as const,
          reason: "api_limit_24m",
        },
        { stream, fromAt: from, toAt: now, status: "complete" as const, reason: null },
      ]),
      cursor: { from: from.toISOString() },
      historyFrom: from,
      openingRates: {},
    }),
    fetchHistory: async () => ({ points: [], coverage: [] }),
  }));
  try {
    await connectInvestmentProvider(
      ctx,
      "ccxt:binance",
      { api_key: "e2e-not-a-key-0003", secret: "e2e-not-a-key-0004" },
      {
        kind: "existing",
        accountId: (await createAccount(ctx, { name: "Binance", type: "crypto", currency: "EUR" })).id,
      },
    );
  } finally {
    setSourcesForTests(null);
  }
  const binance = (await listConnections(ctx)).find((one) => one.provider === "ccxt:binance");
  if (!binance) throw new Error("e2e: the Binance connection is missing");
  await saveSchedule(ctx, binance.id, { rules: [] });
}

/**
 * The instrument the portfolio's journeys buy (R5d): Vanguard FTSE All-World, as OpenFIGI and ESMA
 * FIRDS describe it. The registry is the instance's: it is kept the way a person's search keeps it,
 * with the instance's prices plugin, and the registers are answered here so the seed asks nobody.
 * An instrument the registry already knows is left as it is.
 */
export const PORTFOLIO_ISIN = "IE00BK5BQT80";
const REGISTERS = (async (input: string | URL | Request) => {
  const figi = [
    {
      data: [
        {
          name: "VANGUARD FTSE ALL-WORLD UCITS",
          ticker: "VWCE",
          exchCode: "IM",
          shareClassFIGI: "BBG00RHP3JF9",
          securityType: "ETP",
        },
        {
          name: "VANGUARD FTSE ALL-WORLD UCITS",
          ticker: "VWCE",
          exchCode: "GY",
          shareClassFIGI: "BBG00RHP3JF9",
          securityType: "ETP",
        },
      ],
    },
  ];
  const firds = {
    response: {
      docs: [
        {
          gnr_full_name: "Vanguard FTSE All-World UCITS ETF USD Accumulating",
          gnr_cfi_code: "CEOJLS",
          gnr_notional_curr_code: "USD",
        },
      ],
    },
  };
  return new Response(JSON.stringify(new URL(String(input)).host === "api.openfigi.com" ? figi : firds));
}) as typeof globalThis.fetch;

async function portfolioInstrument(): Promise<string> {
  const plugin = await pricesPlugin();
  const found = await searchInstruments(PORTFOLIO_ISIN, {
    fetch: REGISTERS,
    priceSourceId: plugin?.config.id ?? null,
  });
  return found.items[0].instrumentId;
}

/** A service kept by value: an investment account typed by hand, worth 3.000 € since a month ago. */
async function valueService(email: string): Promise<void> {
  const ctx = await contextOf(email);
  const on = addDays(today(ctx.timeZone), -30);
  const account = await createAccount(ctx, { name: "Titoli", type: "investment", currency: "EUR" });
  await saveBalanceEntry(ctx, account.id, { on, cents: 300_000n });
  await createManualService(ctx, { accountId: account.id, category: "broker", url: null });
}

/**
 * The manual portfolio (R5d): `portfolio` has «Broker», made today, with a deposit of 5.000 € and 10
 * shares bought at 100 € on Borsa Italiana, and «Titoli» kept by value; `portfolioJourney` has «Titoli» only.
 */
export async function seedPortfolio(): Promise<void> {
  const instrumentId = await portfolioInstrument();
  const ctx = await contextOf(USERS.portfolio.email);
  const on = today(ctx.timeZone);
  const { accountId } = await createPortfolioWithAccount(ctx, { name: "Broker", currency: "EUR", url: null });
  await typedFlow(ctx, accountId, { kind: "deposit", on, amountCents: 500_000n });
  await addAsset(ctx, accountId, {
    asset: { instrument: { instrumentId, mic: "XMIL" } },
    on,
    quantity: parseDecimal("10", QUANTITY_SCALE),
    unitPrice: parseDecimal("100", PRICE_SCALE),
  });
  await valueService(USERS.portfolio.email);
  await valueService(USERS.portfolioJourney.email);
}

/**
 * A manual portfolio's money in (PERS-815): «Broker», a manual portfolio, and «Conto corrente», a
 * manual account with a giroconto of 1.000 € to it today — its leg on «Broker» is the deposit.
 */
export async function seedLegs(): Promise<void> {
  const ctx = await contextOf(USERS.legs.email);
  const on = today(ctx.timeZone);
  const bank = await createAccount(ctx, {
    name: "Conto corrente",
    type: "checking",
    currency: "EUR",
    openingBalance: { on: addDays(on, -30), cents: 5_000_00n },
  });
  const { accountId } = await createPortfolioWithAccount(ctx, { name: "Broker", currency: "EUR", url: null });
  await createManualTransaction(ctx, {
    kind: "expense",
    amountCents: 1_000_00n,
    on,
    accountId: bank.id,
    categoryId: null,
    payee: "BROKER SPA",
    transferAccountId: accountId,
  });
  await rebuildDerivedBalances(ctx, [bank.id, accountId], { manualChanged: true });
}

/**
 * «Edit» of an operation and the Activity's order (PERS-693): «Broker», a manual portfolio, with three
 * incomes written out of date order — 5.000 € ten days ago, then 100 € twenty days ago, then 200 € ten
 * days ago — and two accounts of the person, «Conto deposito» and «Conto corrente». By day the Activity
 * lists 200, 5.000, 100; by the moment of writing it would list 200, 100, 5.000. No deposit: the money
 * in is the account's movements (PERS-815).
 */
export async function seedEditOps(): Promise<void> {
  const ctx = await contextOf(USERS.editOps.email);
  const on = today(ctx.timeZone);
  await createAccount(ctx, { name: "Conto deposito", type: "savings", currency: "EUR" });
  await createAccount(ctx, { name: "Conto corrente", type: "checking", currency: "EUR" });
  const { accountId } = await createPortfolioWithAccount(ctx, { name: "Broker", currency: "EUR", url: null });
  const income = (days: number, amountCents: bigint) =>
    recordOperation(ctx, accountId, { kind: "income", on: addDays(on, -days), amountCents });
  await income(10, 500_000n);
  await income(20, 10_000n);
  await income(10, 20_000n);
}

/**
 * The instruments of the basket plans (PERS-681, docs/design/investments-plans-whole-shares.md §2.3):
 * ISINs of their own with a right check digit (ISO 6166) under the user-assigned country «XX», so no
 * real security of a shared registry has them (on the site a real ISIN is already there, with its own
 * markets and prices, and the plans would wait for a close), priced by a source of the seed's, so
 * their close of today is known without the instance's prices plugin. The closes are the design's examples 1 and 2;
 * «Zeta» has none. The registers are answered here, as for the portfolio's instrument.
 */
const PLAN_SOURCE = "e2e-prices";
const BASKET = [
  { key: "alfa", isin: "XXE2EPLAN015", name: "Alfa World ETF", close: "41.30" },
  { key: "beta", isin: "XXE2EPLAN023", name: "Beta Bond ETF", close: "18.75" },
  { key: "gamma", isin: "XXE2EPLAN031", name: "Gamma Gold ETC", close: "9.10" },
  { key: "delta", isin: "XXE2EPLAN049", name: "Delta Europe ETF", close: "55" },
  { key: "epsilon", isin: "XXE2EPLAN056", name: "Epsilon EM ETF", close: "38" },
  { key: "zeta", isin: "XXE2EPLAN064", name: "Zeta Small Cap ETF", close: null },
] as const;
type BasketKey = (typeof BASKET)[number]["key"];

function registersOf(one: (typeof BASKET)[number], index: number): typeof globalThis.fetch {
  return (async (input: string | URL | Request) => {
    const figi = [
      {
        data: [
          {
            ticker: `E2E${index}`,
            exchCode: "IM",
            shareClassFIGI: `BBGXXE2EPLN${index}`,
            securityType: "ETP",
          },
        ],
      },
    ];
    const firds = {
      response: {
        docs: [{ gnr_full_name: one.name, gnr_cfi_code: "CEOGLS", gnr_notional_curr_code: "EUR" }],
      },
    };
    return new Response(JSON.stringify(new URL(String(input)).host === "api.openfigi.com" ? figi : firds));
  }) as typeof globalThis.fetch;
}

/** The basket's instruments by key, each with today's close on Borsa Italiana when it has one. */
async function basketInstruments(on: string): Promise<Record<BasketKey, string>> {
  const found = await Promise.all(
    BASKET.map(async (one, index) => {
      const [hit] = (
        await searchInstruments(one.isin, { fetch: registersOf(one, index), priceSourceId: PLAN_SOURCE })
      ).items;
      return { one, hit };
    }),
  );
  const closes = new Map(
    found.flatMap(({ one, hit }) => (one.close === null ? [] : [[hit.listings[0].listingId, one.close]])),
  );
  await refreshPrices({
    source: {
      id: PLAN_SOURCE,
      closes: async (request) => ({
        bars: request.listings.map((one) => ({
          key: one.key,
          on,
          close: closes.get(one.key) ?? "0",
          currency: "EUR",
        })),
        errors: [],
      }),
    },
    markets: [...closes.keys()].map((listingId) => ({ listingId, neededFrom: on })),
    today: on,
    cap: 10,
  });
  return Object.fromEntries(found.map(({ one, hit }) => [one.key, hit.instrumentId])) as Record<
    BasketKey,
    string
  >;
}

/**
 * The registry is the instance's, with no owner, so removing the test users leaves the basket's
 * instruments and their closes behind. This removes every close of the seed's source and every
 * instrument it prices that no asset holds (their markets and closes go by cascade).
 */
export async function removePlanInstruments(): Promise<void> {
  await getDb().delete(instrumentPrices).where(eq(instrumentPrices.source, PLAN_SOURCE));
  const removed = await getDb()
    .delete(instruments)
    .where(
      and(
        inArray(
          instruments.id,
          getDb()
            .select({ id: instrumentListings.instrumentId })
            .from(instrumentListings)
            .where(eq(instrumentListings.priceSource, PLAN_SOURCE)),
        ),
        notInArray(
          instruments.id,
          getDb()
            .select({ id: investmentAssets.instrumentId })
            .from(investmentAssets)
            .where(isNotNull(investmentAssets.instrumentId)),
        ),
      ),
    )
    .returning({ id: instruments.id });
  console.log(`e2e: removed ${removed.length} test instruments`);
}

/**
 * One person's basket plans, all weekly on today's weekday from today, with no fee: the daily job runs
 * once, so each with every price has today's proposal.
 * «Piani», with 1.000 € of cash: «Tre ETF» (example 1, run 1), «Due ETF» (example 2: Epsilon skipped),
 * «Da confermare» (Alfa and Beta at 50 %), «Prezzo mancante» (Zeta has no close, proposed after 5
 * working days), «In attesa» (Zeta only, waiting for its price) and «Convertito» (a plan of R5d after
 * the conversion: no amount). «Altri piani», with 1.000 € of cash: «Senza prezzo» (as «Prezzo
 * mancante», to confirm with Zeta at 0 shares) and «Con addebito» (Alfa and Beta at 50 %, recorded, its
 * bank movement proposed, E7). «Senza liquidità», with no cash and one proposal; «Vuoto», with no plan.
 */
async function planUser(email: string, ids: Record<BasketKey, string>): Promise<void> {
  const ctx = await contextOf(email);
  const on = today(ctx.timeZone);
  const weekly = { frequency: "week" as const, day: dayOfWeek(on) === 0 ? 7 : dayOfWeek(on), startOn: on };
  const basket = (name: string, amountCents: bigint, weights: Partial<Record<BasketKey, number>>) => ({
    ...weekly,
    name,
    amountCents,
    instruments: Object.entries(weights).map(([key, weight]) => ({
      asset: { instrument: { instrumentId: ids[key as BasketKey], mic: "XMIL" } },
      weightBp: (weight ?? 0) * 100,
    })),
  });
  const piani = await createPortfolioWithAccount(ctx, { name: "Piani", currency: "EUR", url: null });
  await typedFlow(ctx, piani.accountId, { kind: "deposit", on, amountCents: 1_000_00n });
  const bank = await createAccount(ctx, {
    name: "Conto corrente",
    type: "checking",
    currency: "EUR",
    openingBalance: null,
  });
  const plans = [
    basket("Tre ETF", 200_00n, { alfa: 50, beta: 30, gamma: 20 }),
    basket("Due ETF", 100_00n, { delta: 70, epsilon: 30 }),
    basket("Da confermare", 200_00n, { alfa: 50, beta: 50 }),
    basket("Prezzo mancante", 100_00n, { alfa: 50, zeta: 50 }),
    basket("In attesa", 100_00n, { zeta: 100 }),
    basket("Convertito", 100_00n, { alfa: 100 }),
  ];
  const made = new Map<string, string>();
  for (const plan of plans) made.set(plan.name, (await createBasketPlan(ctx, piani.accountId, plan)).id);
  // Their purchases have an Activity of their own: «Piani» shows those of «Da confermare» only.
  const others = await createPortfolioWithAccount(ctx, { name: "Altri piani", currency: "EUR", url: null });
  await typedFlow(ctx, others.accountId, { kind: "deposit", on, amountCents: 1_000_00n });
  for (const plan of [
    basket("Senza prezzo", 100_00n, { alfa: 50, zeta: 50 }),
    { ...basket("Con addebito", 200_00n, { alfa: 50, beta: 50 }), debitAccountId: bank.id },
  ])
    made.set(plan.name, (await createBasketPlan(ctx, others.accountId, plan)).id);
  // A plan of R5d after the migration: its instrument at 100 %, its amount to type again (M4).
  await getDb()
    .update(investmentPlans)
    .set({ executionAmountCents: null })
    .where(eq(investmentPlans.id, made.get("Convertito") ?? ""));
  const empty = await createPortfolioWithAccount(ctx, {
    name: "Senza liquidità",
    currency: "EUR",
    url: null,
  });
  await createBasketPlan(ctx, empty.accountId, basket("Senza cassa", 100_00n, { alfa: 100 }));
  await createPortfolioWithAccount(ctx, { name: "Vuoto", currency: "EUR", url: null });
  await runDuePlans(ctx);
  // No close for 5 working days: the job proposes the lines it has, Zeta's to type (§6).
  await getDb()
    .update(investmentPlanRuns)
    .set({ waitingSince: addDays(on, -10) })
    .where(
      inArray(investmentPlanRuns.planId, [made.get("Prezzo mancante") ?? "", made.get("Senza prezzo") ?? ""]),
    );
  await recordWithDebit(ctx, others.accountId, made.get("Con addebito") ?? "", bank.id);
  await runDuePlans(ctx);
}

/**
 * «Con addebito» confirmed as proposed, 2 × 41,30 + 5 × 18,75 = 176,35 €, and that sum out of its debit
 * account on the day: the next job proposes the movement (E7).
 */
async function recordWithDebit(
  ctx: Ctx,
  accountId: string,
  planId: string,
  debitAccountId: string,
): Promise<void> {
  const [proposed] = await listRuns(ctx, accountId, planId);
  const lines = proposed.lines.map((line) => ({
    assetId: line.assetId,
    quantity: parseDecimal(line.quantity, QUANTITY_SCALE),
    unitPrice: parseDecimal(line.price ?? "0", PRICE_SCALE),
  }));
  await confirmBasketRun(ctx, { accountId, planId, runId: proposed.run.id }, { lines });
  await accountMovement(ctx, debitAccountId, proposed.run.dueOn, -176_35n, { payee: "BROKER PIANO" });
}

/** The basket plans (PERS-681): `plans` for the screen check, `plansJourney` for the journey. */
export async function seedPlans(): Promise<void> {
  const on = today((await contextOf(USERS.plans.email)).timeZone);
  const ids = await basketInstruments(on);
  await planUser(USERS.plans.email, ids);
  await planUser(USERS.plansJourney.email, ids);
}
