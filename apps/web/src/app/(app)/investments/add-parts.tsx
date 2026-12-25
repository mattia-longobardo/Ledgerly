"use client";

// The parts «Add investment» takes from Accounts and Funds (rule M2: the page joins two modules, never
// a module). Each is loaded on its own, only when the dialog asks for it.
import { lazy, type ReactNode, Suspense } from "react";
import { type AddInvestmentParts, AddInvestmentPartsContext } from "@/modules/investments/client";

const NewAccountForm = lazy(() =>
  import("@/modules/accounts/client").then((module) => ({ default: module.NewAccountForm })),
);
const NewFundScreen = lazy(() =>
  import("@/modules/funds/client").then((module) => ({ default: module.NewFundScreen })),
);

const PARTS: AddInvestmentParts = {
  newAccount: ({ type, onCreated, cancel }) => (
    <Suspense fallback={null}>
      <NewAccountForm type={type} onCreated={onCreated} cancel={cancel} />
    </Suspense>
  ),
  newFund: (props) => (
    <Suspense fallback={null}>
      <NewFundScreen dialog={props} />
    </Suspense>
  ),
};

export function AddInvestmentPartsProvider({ children }: { children: ReactNode }) {
  return <AddInvestmentPartsContext.Provider value={PARTS}>{children}</AddInvestmentPartsContext.Provider>;
}
