"use client";

// The one list of Investments (rewrite plan R5b, decisions B1, B2, Q2; 11-standardization.md §11.4): the
// chips «All · Stocks and crypto · Pension funds» and the four KPIs of the chip. Every figure is a
// field of `total` and `groups` of `GET /investments/home`: the screen adds nothing up.
import { useTranslations } from "next-intl";
import { KpiTile } from "@ledgerly/ui/kpi-tile";
import { LinkTabs } from "@ledgerly/ui/link-controls";
import { toneOfSign } from "@ledgerly/ui/tone";
import { centsOf } from "../present";
import { chipKpis, CHIPS, type HomeContext } from "./home-view";

type Kpis = HomeContext["home"]["total"];

/** The chips: links, so the choice is in the address with the period, and Back undoes it. */
function Chips({ context }: { context: HomeContext }) {
  const text = useTranslations("investments.portfolio");
  const { chip, section, kept } = context;
  // «All» is no parameter: an empty value drops `group` from the address.
  return (
    <LinkTabs
      label={text("chips")}
      path="/investments"
      params={{ ...section.params, ...kept }}
      name="group"
      current={chip === "all" ? "" : chip}
      options={CHIPS.map((one) => ({ value: one === "all" ? "" : one, label: text(`groups.${one}`) }))}
    />
  );
}

/** The four KPIs (Q2): value today, the money paid in, the gain and the return of the period. */
function KpiRow({ kpis, context }: { kpis: Kpis; context: HomeContext }) {
  const text = useTranslations("investments.portfolio");
  const { money, percent, name } = context;
  const rateNote =
    kpis.rateReason === "ok" || kpis.rateReason === "none" ? undefined : text(`rate.${kpis.rateReason}`);
  return (
    <div className="grid grid-cols-2 gap-4 @4xl:grid-cols-4">
      <KpiTile
        testId="portfolio-value"
        label={text("kpis.value")}
        value={money(kpis.value)}
        note={kpis.valuePartial ? text("kpis.partial") : undefined}
      />
      <KpiTile
        testId="portfolio-paid-in"
        label={text("kpis.paidIn")}
        value={money(kpis.paidIn)}
        note={name}
      />
      <KpiTile
        testId="portfolio-gain"
        label={text("kpis.gain")}
        value={money(kpis.gain, { signed: true })}
        valueTone={toneOfSign(centsOf(kpis.gain))}
        note={name}
      />
      <KpiTile
        testId="portfolio-rate"
        label={text("kpis.rate")}
        value={percent(kpis.rate)}
        valueTone={toneOfSign(kpis.rate ?? null)}
        note={rateNote ?? name}
      />
    </div>
  );
}

/**
 * The chips and the KPIs of the chip. The groups' cards with their rows are gone (owner, 2026-12-12):
 * the services' list and the chart name every account already.
 */
export function HomePortfolio({ context }: { context: HomeContext }) {
  const kpis = chipKpis(context.home, context.chip);
  return (
    <section className="flex flex-col gap-4">
      <Chips context={context} />
      {kpis && <KpiRow kpis={kpis} context={context} />}
    </section>
  );
}
