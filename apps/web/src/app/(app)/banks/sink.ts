// src/app/(app)/banks/sink.ts — the adapter that joins the plugin runtime's port to the modules
// (rewrite plan, rule M8: only the application joins a port and its adapter). The runtime asks
// for "tie these accounts", "write this balance", "write these movements"; this file answers
// with the accounts' and the transactions' own services, and holds no rule of its own beyond
// turning one shape into the other.
import "server-only";
import { ACCOUNT_TYPES } from "@ledgerly/domain/accounts";
import {
  AccountError,
  accountsOfProvider,
  accountsOpenToProvider,
  linkProviderAccounts,
  rebuildDerivedBalances,
  ibanOwnersOf,
  saveProviderBalance,
  saveSourceIbans,
} from "@ledgerly/domain/accounts";
import type { IncomingTransaction } from "@ledgerly/domain/transactions";
import { categorise } from "@ledgerly/domain/transactions";
import {
  categorisableAccountIds,
  dropPendingExcept,
  upsertFromProvider,
} from "@ledgerly/domain/transactions";
import { addSwitchCounts, openSwitches, openSwitchOf } from "@ledgerly/domain/accounts";
import { pocketFilingsOfMovements } from "@ledgerly/domain/pockets";
import { planTransfers } from "@ledgerly/domain/transactions";
import { transferCandidates, writeTransferPairs } from "@ledgerly/domain/transactions";
import type { Ctx } from "@ledgerly/domain/platform/context";
import { type CivilDate, civilDateIn, minutesOfDayIn, wallClockIn } from "@ledgerly/domain/shared/dates";
import { getDb } from "@ledgerly/domain/platform/db";
import { pluginProvider } from "@ledgerly/domain/platform/integrations";
import { isBankPluginProvider } from "@ledgerly/domain/platform/plugins";
import { connectionSharing } from "@ledgerly/plugin-host";
import { exposedAccounts } from "@ledgerly/plugin-host";
import { parseCents } from "@ledgerly/domain/shared/money";
import { type BankSink, type ReadingMovement, SinkRefusal, timeOn } from "@ledgerly/plugin-host";

type AccountType = (typeof ACCOUNT_TYPES)[number];

function accountType(value: string): AccountType {
  const type = ACCOUNT_TYPES.find((one) => one === value);
  if (type === undefined) throw new SinkRefusal();
  return type;
}

/**
 * A movement of a bank as the transactions module takes one from any provider. A bank that gives no
 * time of day gets the reading's, on the movement's day (PERS-907, decided by the owner): only a new
 * row takes it, a row already here keeps the time it has (`keepStoredTime`).
 */
function toIncoming(movement: ReadingMovement, timeZone: string, now: Date): IncomingTransaction {
  const cents = parseCents(movement.amount);
  const credit = movement.direction === "credit";
  // The day of the operation when the bank gives one (a card payment is booked days later).
  const day = movement.operationDay ?? movement.day;
  const timed = timeOn(day, movement.instant, timeZone);
  return {
    externalId: movement.externalId,
    counterpartExternalId: null,
    occurredAt: timed ?? wallClockIn(day, minutesOfDayIn(now, timeZone), timeZone),
    timeKnown: true,
    ...(timed === null ? { timeFromSync: true } : {}),
    amountCents: credit ? cents : -cents,
    currency: movement.currency,
    type: credit ? "income" : "expense",
    state: movement.pending ? "pending" : "cleared",
    payee: movement.payee,
    note: movement.note,
    // A bank gives no category: the cascade gives one after the reading (`afterReading`).
    categoryExternalId: null,
    categoryName: null,
    categoryGroupExternalId: null,
    categoryGroupName: null,
    labels: [],
    raw: movement.raw,
  };
}

export const bankSink: BankSink = {
  async openAccounts(ctx) {
    return (await accountsOpenToProvider(ctx)).map(({ id, name, currency, state }) => ({
      id,
      name,
      currency,
      archived: state === "archived",
    }));
  },

  async linkAccounts(ctx, provider, choices, now) {
    try {
      return await linkProviderAccounts(
        ctx,
        provider,
        choices.map((choice) => ({
          providerAccountId: choice.providerAccountId,
          currency: choice.currency,
          target:
            choice.target.kind === "new"
              ? { kind: "new", name: choice.target.name, type: accountType(choice.target.type) }
              : choice.target,
          iban: choice.iban ?? null,
        })),
        now,
      );
    } catch (error) {
      if (error instanceof AccountError) {
        throw new SinkRefusal(error.code === "iban_exists" ? "iban_exists" : "refused");
      }
      throw error;
    }
  },

  async ibanOwners(ctx, numbers) {
    return ibanOwnersOf(ctx, numbers);
  },

  async saveIbans(ctx, given) {
    await saveSourceIbans(ctx, given);
  },

  async linkedAccounts(ctx, provider) {
    const linked = await accountsOfProvider(ctx, provider);
    return new Map([...linked].map(([key, account]) => [key, { id: account.id, name: account.name }]));
  },

  async writeBalance(ctx, accountId, reading, now) {
    await saveProviderBalance(ctx, accountId, { on: reading.on, cents: parseCents(reading.amount) }, now);
  },

  async writeMovements(ctx, target, movements, now) {
    // An account moved here from another source keeps that source's history up to the cut: the
    // bank's movements of those days are not written, or "only in the bank" and "to check" would
    // become doubles (rewrite plan N4, 04-now.md §4.6.1 point 12).
    const open = await openSwitchOf(ctx, target.accountId);
    const cut = open !== null && open.toProvider === target.provider ? (open.cutDate as CivilDate) : null;
    const kept = cut === null ? movements : movements.filter((movement) => movement.day > cut);
    const outcome = await upsertFromProvider(
      ctx,
      target.accountId,
      kept.map((movement) => toIncoming(movement, ctx.timeZone, now)),
      { provider: target.provider, now },
    );
    return { created: outcome.created, updated: outcome.updated, skipped: outcome.skipped };
  },

  async dropPending(ctx, target, kept) {
    return dropPendingExcept(ctx, target, kept, pocketFilingsOfMovements);
  },

  async afterReading(ctx, accountIds) {
    await rebuildDerivedBalances(ctx, accountIds);
    // A bank gives no category: the cascade reads what the reading brought (rewrite plan N3). It
    // reads only the accounts whose source gives none, so a movement that came with its own
    // category is never touched.
    await categorise(ctx, await categorisableAccountIds(ctx));
    await laterTransfers(ctx, accountIds);
  },
};

/**
 * After every reading of a bank: the transfers between a switched account and the other accounts of
 * its bank that arrived after the switch (H40, "also for the movements to come"). They belong to
 * the switch: "Undo switch" puts them back too.
 */
async function laterTransfers(
  ctx: Pick<Ctx, "userId" | "timeZone">,
  accountIds: readonly string[],
): Promise<void> {
  for (const open of await openSwitches(ctx)) {
    if (!accountIds.includes(open.accountId) || !(await isBankPluginProvider(open.toProvider))) continue;
    const pluginId = open.toProvider.slice(pluginProvider("").length);
    // The bank's connection of today, not the one of the switch: a bank disconnected and connected
    // again has a new connection, and the switch stays open across it.
    const sharing = await connectionSharing(ctx, pluginId, open.toProviderAccountId);
    if (sharing === null) continue;
    const exposed = await exposedAccounts(
      ctx,
      { pluginId, connectionId: sharing.connection.id },
      bankSink,
    ).catch(() => null);
    if (exposed === null) continue;
    const others = exposed.accounts.flatMap((one) =>
      one.linked && one.linked.id !== open.accountId ? [one.linked.id] : [],
    );
    const since = civilDateIn(open.appliedAt, ctx.timeZone);
    const candidates = await transferCandidates(ctx, [open.accountId, ...others], since);
    const plan = planTransfers(open.accountId, others, candidates);
    if (plan.pairs.length === 0) continue;
    const count = await getDb().transaction((tx) => writeTransferPairs(tx, ctx, open.id, plan.pairs));
    await addSwitchCounts(ctx, open.id, { transfers: count });
  }
}
