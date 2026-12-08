// modules/transactions/service/own-accounts.ts — how a movement names one of the person's own
// accounts: the IBANs and the bank texts the giroconti go by, and the other party's IBAN of a card
// (PERS-903). An IBAN is a personal datum: nothing here logs it (H45).
import { getAccount, listAccounts } from "../../accounts";
import type { Ctx } from "../../../platform/context";
import { ibansInText } from "../../../platform/iban";
import { normalizeIban, type OwnNames } from "../rules";
import { parseId, requireTransaction } from "./guards";

type Who = Pick<Ctx, "userId">;

/**
 * The IBANs and the bank texts of the person's open accounts. An archived account names no
 * giroconto (PERS-903, decision D2: it replaces 6A, which counted archived accounts too).
 */
export async function ownNames(ctx: Who): Promise<OwnNames> {
  const open = await listAccounts(ctx);
  return {
    ibans: open.flatMap((account) => {
      const iban = normalizeIban(account.iban);
      return iban === null ? [] : [{ accountId: account.id, iban }];
    }),
    bankTexts: open.flatMap((account) =>
      account.bankText ? [{ accountId: account.id, text: account.bankText }] : [],
    ),
  };
}

/**
 * The IBAN of the other party of a movement, for its own card only (PERS-903, H45): the one the bank
 * gave, or else the first checked IBAN of its text that is not its own account's. `null` without one.
 */
export async function counterpartyIbanOf(ctx: Who, id: string): Promise<string | null> {
  const row = await requireTransaction(ctx, parseId(id));
  const given = normalizeIban(row.counterpartyIban);
  if (given !== null) return given;
  const own = normalizeIban((await getAccount(ctx, row.accountId))?.iban);
  return (
    ibansInText(`${row.payee ?? ""} ${row.note ?? ""} ${row.rawText ?? ""}`).find((iban) => iban !== own) ??
    null
  );
}
