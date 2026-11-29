// The MCP tools of the Positions and Activity tabs (`get_investment_positions`, `get_investment_activity`):
// their title, sentence and arguments, kept apart so that `investments.ts` stays under 400 lines.
import { z } from "zod";
import { periodQuery } from "../funds/shared";
import { ACTIVITY_FAMILIES } from "./shared";

const accountArgument = z.uuid().describe("The service's accountId, from list_investments.");

export const activityTool = {
  title: "Investment activity",
  description:
    "The events of one investment service in a period (default: the year running; `period` = all, a " +
    "year, or custom with `from` and `to`), as GET /api/v1/investments/{accountId}/activity: fifty a " +
    "page, newest first — buys and sells with quantity, price, amount and fee, deposits and " +
    "withdrawals, income, fees — with the counts by family, the months and the money in and out. " +
    "Filter by `family`, by text (`q`, in the asset's name, symbol and note) or by `asset_id`; " +
    "`page` from 1. For a manual service, the bank movements of its account. Read only. Take the " +
    "account id from list_investments.",
  arguments: {
    account_id: accountArgument,
    period: periodQuery.shape.period,
    from: periodQuery.shape.from,
    to: periodQuery.shape.to,
    family: z.enum(ACTIVITY_FAMILIES).optional().describe("trades, flows, income, fees or other."),
    q: z
      .string()
      .max(100)
      .optional()
      .describe("Text searched in the asset's name and symbol and in the note."),
    asset_id: z.uuid().optional().describe("Only the events of this asset."),
    page: z.number().int().min(1).optional().describe("The page, from 1; fifty events a page."),
  },
  pathArguments: { accountId: "account_id" },
  queryArguments: { assetId: "asset_id" },
};

export const positionsTool = {
  title: "Investment positions",
  description:
    "The positions of one investment service in a period (default: the year running; `period` = all, " +
    "a year, or custom with `from` and `to`), as GET /api/v1/investments/{accountId}/positions: the " +
    "positions open on its last day with quantity, average cost, price, value and gain in the " +
    "service's `currency`, the positions closed in the period and ever with what they realized, and " +
    "`latestReading`, the day of the last reading. Amounts are decimal strings. Read only. Take the " +
    "account id from list_investments.",
  arguments: {
    account_id: accountArgument,
    period: periodQuery.shape.period,
    from: periodQuery.shape.from,
    to: periodQuery.shape.to,
  },
  pathArguments: { accountId: "account_id" },
};

export const homeTool = {
  title: "Investments overview",
  description:
    "The home of Investments in a period (default: the year running; `period` = all, a year, or " +
    "custom with `from` and `to`), as GET /api/v1/investments/home: today's totals in the display " +
    "`currency`, the allocation by asset class, by service and by currency, the pension funds, each " +
    "service with its P&L and contribution in the period, and the alerts. `group` (all, " +
    "stocks_crypto, pension_funds) picks the layers of the chart. Amounts are decimal strings. Read only.",
};
