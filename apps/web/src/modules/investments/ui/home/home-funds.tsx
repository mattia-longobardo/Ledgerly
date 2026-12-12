"use client";

// The pension funds in the services' list of the Investments home (owner, 2026-12-12): the funds the
// chart draws for the chip, in the chart's colours, with Funds' gain and return of the period.
import { useTranslations } from "next-intl";
import { NULL_DISPLAY } from "@ledgerly/format/format";
import { cn } from "@ledgerly/ui/cn";
import { SeriesToggle } from "@ledgerly/ui/highlight";
import { Link } from "@ledgerly/ui/router";
import { Td, Tr } from "@ledgerly/ui/table";
import { TONE_TEXT, toneOfSign } from "@ledgerly/ui/tone";
import { centsOf } from "../present";
import { chartLayers, chipKpis, type HomeContext, type HomeService } from "./home-view";

type FundSeries = NonNullable<HomeContext["home"]["chart"]["funds"]>[number];
type FundRow = HomeContext["home"]["groups"][number]["rows"][number];

/** A pension fund beside the services: its row of the list, its layer of the chart and that layer's colour. */
export interface ListedFund {
  row: FundRow;
  series: FundSeries;
  color: string;
}

/**
 * The pension funds the chart draws for the chip, in its colours (owner, 2026-12-12): with «All»,
 * the list has every layer of the chart. Each with Funds' gain and return of the period.
 */
export function listedFunds(home: HomeContext["home"]): ListedFund[] {
  const drawn = new Map((home.chart.funds ?? []).map((one) => [one.accountId, one]));
  const colors = new Map(chartLayers(home).map((layer) => [layer.key, layer.color]));
  const rows = home.groups.find((group) => group.id === "pension_funds")?.rows ?? [];
  return rows.flatMap((row) => {
    const series = drawn.get(row.accountId);
    return series ? [{ row, series, color: colors.get(row.accountId)! }] : [];
  });
}

/**
 * Each row's weight: the API's share of the services while they are alone; with the funds listed, a
 * share of the chip's total value, so that the column still adds up to 100 %.
 */
export function weightsOf(context: HomeContext, funds: readonly ListedFund[]) {
  const { home, chip } = context;
  const total = centsOf(chipKpis(home, chip)?.value ?? null);
  const share = (value: string | null) => {
    const cents = centsOf(value);
    return cents === null || total === null || total === 0n ? null : Number(cents) / Number(total);
  };
  return {
    service: (service: HomeService) => (funds.length > 0 ? share(service.displayValue) : service.weight),
    fund: (fund: ListedFund) => share(fund.row.displayValue),
  };
}

/** A pension fund's name: its toggle in the chart's colour, the link to its page, its kind. */
function FundName({ fund, context }: { fund: ListedFund; context: HomeContext }) {
  const text = useTranslations("investments");
  return (
    <span className="flex flex-col items-start">
      <span className="flex min-w-0 items-center gap-1">
        <SeriesToggle
          seriesKey={fund.row.accountId}
          color={fund.color}
          label={text("home.services.highlight", { name: fund.row.name })}
        />
        <Link
          href={context.serviceHref(fund.row.accountId)}
          className="focus-ring inline-flex min-h-6 min-w-0 items-center rounded-sm font-medium hover:underline"
        >
          <span className="truncate">{fund.row.name}</span>
        </Link>
      </span>
      <span className="pl-7 text-sm text-muted">
        {text(
          `portfolio.kinds.${fund.row.kind === "accumulation_plan" ? "accumulation_plan" : "pension_fund"}`,
        )}
      </span>
    </span>
  );
}

function FundGain({ fund, context }: { fund: ListedFund; context: HomeContext }) {
  const text = useTranslations("investments");
  const gain = fund.series.gain;
  if (gain === null) return <span className="text-muted">{text("home.services.unavailable")}</span>;
  return (
    <span className={cn("font-semibold", TONE_TEXT[toneOfSign(centsOf(gain))])}>
      {context.money(gain, { signed: true })}
    </span>
  );
}

function FundReturn({ fund, context }: { fund: ListedFund; context: HomeContext }) {
  const rate = fund.series.rate;
  return (
    <span className={TONE_TEXT[rate === null ? "muted" : toneOfSign(rate)]}>{context.percent(rate)}</span>
  );
}

/** The pension funds after the services: the table's rows, and the cards below `md`. */
export function fundRows(
  funds: readonly ListedFund[],
  context: HomeContext,
  weight: (fund: ListedFund) => number | null,
) {
  const { money, percent } = context;
  const table = funds.map((fund) => (
    <Tr key={fund.row.accountId} data-testid="fund-row" data-series-row={fund.row.accountId}>
      <Td className="py-1">
        <FundName fund={fund} context={context} />
      </Td>
      <Td align="right" className="py-1">
        {money(fund.row.displayValue)}
      </Td>
      <Td align="right">
        <FundGain fund={fund} context={context} />
      </Td>
      <Td align="right">
        <FundReturn fund={fund} context={context} />
      </Td>
      <Td muted>{NULL_DISPLAY}</Td>
      <Td align="right">{percent(weight(fund), false)}</Td>
    </Tr>
  ));
  const cards = funds.map((fund) => (
    <li
      key={fund.row.accountId}
      data-testid="fund-item"
      data-series-row={fund.row.accountId}
      className="flex items-start justify-between gap-3 border-t border-border px-4 py-2.5"
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <FundName fund={fund} context={context} />
        <span className="pl-7 text-sm text-muted tabular-nums">
          {[money(fund.row.displayValue), percent(weight(fund), false)].join(" · ")}
        </span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5 text-right tabular-nums">
        <FundGain fund={fund} context={context} />
        <span className="text-sm">
          <FundReturn fund={fund} context={context} />
        </span>
      </span>
    </li>
  ));
  return { table, cards };
}
