// The wiring of the domain's ports (10-modularity.md §10.3: «il collegamento è in apps/api e
// apps/worker»): a port is declared by the module that uses it and realised by the module above it,
// and only an application knows both. Every process calls it once, before any request, job or
// test: the web server (`instrumentation.ts`), the worker, the test projects and the scripts.
import { wireAccounts } from "@ledgerly/domain/accounts";
import { payrollSource, syncFundContributions, valuationAccountIds, wireFunds } from "@ledgerly/domain/funds";
import {
  linkedPayeeKeys,
  managedAccountsOfInvestments,
  refreshPortfolioValues,
  wireInvestments,
} from "@ledgerly/domain/investments";
import { wireSubscriptions } from "@ledgerly/domain/subscriptions";
import {
  closesUpTo,
  FALLBACK_MIC,
  instrumentById,
  isStale,
  lastCloses,
  listingsOf,
  marketKey,
} from "@ledgerly/domain/instruments";
import { payrollDirectory, payrollLeaveBalances, wirePayroll } from "@ledgerly/domain/payroll";
import { wireTimeoff } from "@ledgerly/domain/timeoff";
import { wireAuth } from "@ledgerly/domain/platform/auth";
import { startOnboarding } from "@ledgerly/domain/users";
import { addonOn } from "@ledgerly/domain/platform/context";
import {
  cashLegsOfTransactions,
  fundGirocontiOfTransactions,
  movementsOfAccounts,
} from "@ledgerly/domain/transactions";
import {
  leaveCalendar,
  openCalendar,
  openSource,
  wireCalendar,
  wireSinks,
  wireSource,
} from "@ledgerly/plugin-host";
import { leaveSink, movementsSink } from "./plugin-sinks";

// Without Payroll (H52, PA12) time off and funds stay on, without what the payslips gave them: time off
// has no balances from the payslips, a fund's detail no codes or documents of a payslip.
const leaveBalances: NonNullable<Parameters<typeof wireTimeoff>[0]["balances"]> = {
  snapshotHistory: async (ctx) => (addonOn(ctx, "payroll") ? payrollLeaveBalances.snapshotHistory(ctx) : []),
  eventsOf: async (ctx, year) => (addonOn(ctx, "payroll") ? payrollLeaveBalances.eventsOf(ctx, year) : []),
};
const payslips: Parameters<typeof wireFunds>[0]["payslips"] = {
  codeRoles: async (ctx) => (addonOn(ctx, "payroll") ? payrollDirectory.codeRoles(ctx) : []),
  payslipDocuments: async (ctx) =>
    addonOn(ctx, "payroll") ? payrollDirectory.payslipDocuments(ctx) : new Map(),
};

export function wireDomain(): void {
  wireAuth({ userCreated: startOnboarding });
  wireAccounts({
    movements: movementsOfAccounts,
    managed: {
      ...managedAccountsOfInvestments,
      valuedByStatements: valuationAccountIds,
      // A manual portfolio's value (PERS-815) and a fund's voluntary contributions (PERS-821) follow
      // the movements of their accounts.
      refreshValues: async (ctx, accountIds) => {
        await refreshPortfolioValues(ctx, accountIds);
        await syncFundContributions(ctx, accountIds);
      },
    },
  });
  wireSource({ open: openSource });
  wireCalendar({ open: openCalendar });
  wireSinks({ movements: movementsSink, leave: leaveSink });
  wireTimeoff({ calendar: leaveCalendar, balances: leaveBalances });
  wirePayroll({ listeners: [payrollSource] });
  wireFunds({ payslips, giroconti: fundGirocontiOfTransactions });
  wireSubscriptions({ linked: { payeeKeys: linkedPayeeKeys } });
  wireInvestments({
    funds: { accountIds: valuationAccountIds },
    legs: cashLegsOfTransactions,
    prices: {
      fallbackMic: FALLBACK_MIC,
      instrumentById,
      listingsOf,
      marketKey,
      closesUpTo,
      lastCloses,
      isStale,
    },
  });
}
