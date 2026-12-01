import { describe, expect, it } from "vitest";
import {
  type AccountMovementLike,
  type Book,
  type EventLike,
  flowsOn,
  isTypedFlow,
  movementEvents,
  paidByTrades,
  valueAt,
} from "./rules";

function movement(
  id: string,
  on: string,
  cents: bigint,
  type: AccountMovementLike["type"] = "transfer",
): AccountMovementLike {
  return { id, on, occurredAt: new Date(`${on}T12:00:00Z`), cents, transferGroupId: null, type };
}

function trade(id: string, on: string, kind: "buy" | "sell" | "deposit", amountCents: bigint): EventLike {
  return {
    id,
    on,
    occurredAt: new Date(`${on}T12:00:00Z`),
    seq: 0n,
    origin: "manual",
    transferGroupId: null,
    operations: [
      {
        leg: "main",
        holdingId: kind === "deposit" ? null : "h1",
        kind,
        quantity: null,
        unitPrice: null,
        priceCurrency: kind === "deposit" ? null : "EUR",
        amountCents,
        fxRate: null,
        validUntil: null,
      },
    ],
  };
}

describe("the account's movements of a manual portfolio (PERS-815)", () => {
  it("are its deposits and withdrawals from its first day", () => {
    const events = movementEvents(
      [
        movement("before", "2026-11-01", 50_00n),
        movement("in", "2026-11-11", 8_000_00n),
        movement("out", "2026-11-19", -2_006_21n),
        movement("zero", "2026-11-20", 0n),
      ],
      "2026-11-11",
    );
    expect(
      events.map((event) => [event.id, event.operations[0].kind, event.operations[0].amountCents]),
    ).toEqual([
      ["in", "deposit", 8_000_00n],
      ["out", "withdrawal", -2_006_21n],
    ]);
  });

  it("leave out the debit of a purchase the bank booked: the nearest, of the same amount, once", () => {
    const paid = paidByTrades(
      [
        movement("giroconto", "2026-11-02", -1_000_00n, "transfer"),
        movement("far", "2026-11-09", -1_000_00n, "expense"),
        movement("debit", "2026-11-04", -1_000_00n, "expense"),
        movement("other", "2026-11-03", -999_00n, "expense"),
        movement("credit", "2026-11-12", 500_00n, "income"),
      ],
      [trade("buy", "2026-11-02", "buy", -1_000_00n), trade("sell", "2026-11-11", "sell", 500_00n)],
    );
    // A giroconto is money moved, never a trade's payment; «far» is 7 days off.
    expect([...paid].sort()).toEqual(["credit", "debit"]);
  });

  it("pair a trade and its fee booked apart, settled T+2 over a weekend", () => {
    const buy = trade("buy", "2026-11-05", "buy", -1_000_00n);
    const withFee: EventLike = {
      ...buy,
      operations: [
        ...buy.operations,
        { ...buy.operations[0], leg: "fee", kind: "fee", holdingId: null, amountCents: -2_95n },
      ],
    };
    const paid = paidByTrades(
      [
        movement("debit", "2026-11-09", -1_000_00n, "expense"),
        movement("fee", "2026-11-09", -2_95n, "expense"),
      ],
      [withFee],
    );
    expect([...paid].sort()).toEqual(["debit", "fee"]);
  });

  it("pair no movement with a deposit typed before, which no longer counts", () => {
    const typed = trade("typed", "2026-11-11", "deposit", 8_000_00n);
    expect(isTypedFlow(typed)).toBe(true);
    expect(paidByTrades([movement("m", "2026-11-11", 8_000_00n, "income")], [typed]).size).toBe(0);
  });

  it("make the cash, the value and the net deposits of the book", () => {
    const flows = movementEvents(
      [movement("in", "2026-11-11", 8_000_00n), movement("debit", "2026-11-12", -1_000_00n, "expense")],
      "2026-11-11",
      new Set(["debit"]),
    );
    const book: Book = {
      currency: "EUR",
      periods: [
        {
          fromOn: "2026-11-11",
          startsAt: new Date("2026-11-11T00:00:00Z"),
          mode: "assets",
          origin: "manual",
        },
      ],
      events: [...flows, trade("buy", "2026-11-12", "buy", -1_000_00n)],
      holdings: [],
      readings: [],
      reconciliations: [],
    };
    // The purchase takes 1.000 € of cash once; the asset has no holding here, so its value is 0.
    expect(valueAt(book, "2026-11-12", new Map()).cashCents).toBe(7_000_00n);
    expect(flowsOn(book, "2026-11-12")).toEqual({
      openingCents: 0n,
      depositedCents: 8_000_00n,
      withdrawnCents: 0n,
    });
  });
});
