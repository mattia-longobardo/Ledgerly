// The voluntary contributions a fund's account movements ask for (PERS-821): pure rules.
import { describe, expect, it } from "vitest";
import type { AccountInflow } from "../../transactions/queries";
import { contributionChanges, type HeldContribution } from "./movements";

const FUNDS = [{ id: "fund-a", accountId: "acc-a" }];
const inflow = (over: Partial<AccountInflow> = {}): AccountInflow => ({
  id: "mov-1",
  accountId: "acc-a",
  on: "2026-03-17",
  cents: 251_00n,
  partnerId: null,
  ...over,
});
const held = (over: Partial<HeldContribution> = {}): HeldContribution => ({
  id: "op-1",
  fundId: "fund-a",
  on: "2026-03-17",
  workerCents: 251_00n,
  feesCents: 1_00n,
  originKey: "manual:x",
  transactionId: null,
  legTransactionId: "mov-1",
  ...over,
});
const noFee = () => null;

describe("the contributions of a fund's account movements", () => {
  it("makes one contribution of a movement into the account, tied to the bank's leg", () => {
    const changes = contributionChanges(FUNDS, [inflow({ partnerId: "bank-1" })], [], () => 1_00n);
    expect(changes).toEqual({
      insert: [
        {
          fundId: "fund-a",
          inflow: inflow({ partnerId: "bank-1" }),
          transactionId: "bank-1",
          feeCents: 1_00n,
        },
      ],
      update: [],
      remove: [],
    });
  });

  it("changes nothing for a contribution already in line with its movement: a second run writes nothing", () => {
    expect(contributionChanges(FUNDS, [inflow()], [held()], noFee)).toEqual({
      insert: [],
      update: [],
      remove: [],
    });
  });

  it("follows the movement's day and amount, and keeps the fee when it still fits", () => {
    const changes = contributionChanges(
      FUNDS,
      [inflow({ on: "2026-03-18", cents: 300_00n })],
      [held()],
      noFee,
    );
    expect(changes.update).toEqual([
      { id: "op-1", on: "2026-03-18", workerCents: 300_00n, feesCents: 1_00n, legTransactionId: "mov-1" },
    ]);
    const smaller = contributionChanges(FUNDS, [inflow({ cents: 50n })], [held()], noFee);
    expect(smaller.update[0]).toMatchObject({ workerCents: 50n, feesCents: 0n });
  });

  it("gives the debits job's contribution the leg of its bank movement, never a second one", () => {
    const fromJob = held({
      id: "op-job",
      legTransactionId: null,
      transactionId: "bank-1",
      originKey: "rule:bank-1",
    });
    const changes = contributionChanges(FUNDS, [inflow({ partnerId: "bank-1" })], [fromJob], noFee);
    expect(changes.insert).toEqual([]);
    expect(changes.update).toEqual([
      { id: "op-job", on: "2026-03-17", workerCents: 251_00n, feesCents: 1_00n, legTransactionId: "mov-1" },
    ]);
  });

  it("does not tie a new contribution to a bank movement another one holds", () => {
    const other = held({ id: "op-2", legTransactionId: "mov-9", transactionId: "bank-1" });
    const changes = contributionChanges(
      FUNDS,
      [inflow({ id: "mov-9", partnerId: "bank-1" }), inflow({ id: "mov-2", partnerId: "bank-1" })],
      [other],
      noFee,
    );
    expect(changes.insert).toMatchObject([{ inflow: { id: "mov-2" }, transactionId: null }]);
  });

  it("removes the contribution whose movement is no money in any more, or was deleted", () => {
    const gone = held();
    const deleted = held({ id: "op-3", legTransactionId: null, originKey: "movement:mov-3" });
    const typed = held({ id: "op-4", legTransactionId: null, originKey: "manual:y" });
    expect(contributionChanges(FUNDS, [], [gone, deleted, typed], noFee).remove).toEqual(["op-1", "op-3"]);
  });

  it("leaves the movements of an account that values no fund", () => {
    expect(contributionChanges(FUNDS, [inflow({ accountId: "acc-b" })], [], noFee).insert).toEqual([]);
  });
});
