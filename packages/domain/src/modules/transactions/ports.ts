// The ports of transactions. Out: the adapter of the port `MovementsPort` of accounts (audit
// ACC-8), what accounts reads of the movements, realised here; the application wires it
// (`wireDomain`). In: `TransactionsProvider` (audit TRX-6), what a source of movements gives.
import type { Ctx } from "../../platform/context";
import { duplicatesOf, markDuplicate, twinOf } from "./service/duplicates";
import { dailyNetByAccount, manualMovementsByAccount, transactionIdsOfAccount } from "./queries/movements";
import { getTransaction } from "./queries/movements";
import { chooseTransferSide, linkOwnTransfers } from "./service/giroconti";
import { settleLegs, writeLegs } from "./service/legs";
import { twinAccountsOf } from "./service/twins";

export const movementsOfAccounts = {
  dailyNetByAccount,
  manualMovementsByAccount,
  transactionIdsOfAccount,
  twinAccountsOf,
  linkOwnTransfers,
  twinOf,
  markDuplicate,
  duplicatesOf,
};

/**
 * The adapter of the ports `CashLegs` of investments and funds (PERS-651): the account's leg of a
 * deposit, a withdrawal or a voluntary contribution, written and paired here.
 */
export const cashLegsOfTransactions = { writeLegs, settleLegs };

/**
 * The adapter of the port `Giroconti` of funds (PERS-821): the bank movement that paid a fund becomes
 * a giroconto into the fund's account, whose leg is then written there (PERS-733). Never over a
 * pair, nor over what the person chose for the movement (the `type` marker), unless that was already
 * this giroconto.
 */
export const fundGirocontiOfTransactions = {
  async girocontoInto(ctx: Pick<Ctx, "userId" | "timeZone">, transactionId: string, accountId: string) {
    const row = await getTransaction(ctx, transactionId);
    if (!row || row.transferGroupId !== null || row.amountCents >= 0n) return;
    const already = row.type === "transfer" && row.transferAccountId === accountId;
    if (row.locallyEdited.includes("type") && !already) return;
    await chooseTransferSide(ctx, transactionId, { kind: "account", accountId });
  },
};

/**
 * What another module files a movement under (PERS-957: a pocket), for the booked movement that
 * takes a pending one's place: which rows are filed, and the move of their filing to the booked row
 * (never over one the booked row has already). The caller passes it; without it nothing moves.
 */
export interface MovementFilings {
  filed(ctx: Pick<Ctx, "userId">, ids: readonly string[]): Promise<Set<string>>;
  move(ctx: Pick<Ctx, "userId">, pairs: ReadonlyMap<string, string>): Promise<void>;
}

/**
 * A source of movements as transactions sees it (audit TRX-6): the provider id its movements and
 * categories are linked under (`provider_links`), and the deletion at the source that a local
 * category deletion is mirrored to. Each source realises it in its own folder; the caller picks one
 * and passes it, so the module names no provider and has no default.
 */
export interface TransactionsProvider<Deletion = unknown> {
  readonly provider: string;
  /** Deletes the categories with these external ids at the source; the caller reports the outcome. */
  deleteCategories(ctx: Pick<Ctx, "userId">, externalIds: readonly string[]): Promise<Deletion>;
}
