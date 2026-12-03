"use client";

// The price of a position of a manual portfolio (R5d): automatic (the market's daily close) or typed
// by hand, its day, and «to update» when the server says it is older than 5 working days. The row's
// `⋯` changes the mode of that position; the server refuses `auto` on a market it has no price for.
import { useTranslations } from "next-intl";
import { formatDate } from "@ledgerly/format/format";
import { Badge } from "@ledgerly/ui/badge";
import { setPriceMode } from "../../calls";
import { useOutcome } from "../dialog-kit";
import type { PositionsPage } from "../positions/positions-view";

interface Price {
  mode: "auto" | "manual" | "provider";
  on: string | null;
  stale: boolean;
}

/** The price mode and its day, in the row; it changes from the row's `⋯` (see `usePriceModeItem`). */
export function PriceMode({ view, price }: { view: PositionsPage; price: Price }) {
  const text = useTranslations("investments.portfolioOps");
  const day = price.on === null ? null : formatDate(price.on, "dayMonth", view.page.say.locale);
  const mode = price.mode === "auto" ? text("priceAuto") : text("priceManual");
  return (
    <span className="flex flex-wrap items-center gap-1 text-sm text-muted" data-testid="price-mode">
      <span>{day === null ? mode : text("priceOn", { mode, date: day })}</span>
      {price.stale && <Badge tone="warn">{text("stale")}</Badge>}
    </span>
  );
}

/** The `⋯` item that turns the price mode over; none on a past period or a provider's price. */
export function usePriceModeItem(
  view: PositionsPage,
  holdingId: string | null,
  name: string,
  price: Price | undefined,
): { label: string; onSelect: () => void } | null {
  const text = useTranslations("investments.portfolioOps");
  const outcome = useOutcome();
  if (price === undefined || holdingId === null || view.past || price.mode === "provider") return null;
  const next = price.mode === "auto" ? "manual" : "auto";
  return {
    label: next === "auto" ? text("priceToAuto") : text("priceToManual"),
    onSelect: async () =>
      outcome(await setPriceMode(view.page.id, holdingId, next), text("priceSaved", { name })),
  };
}
