"use client";

// What «Add investment» borrows from other modules: the form of a new account (Accounts) and the steps
// of a new pension fund (Funds). A module never imports another one (rule M2), so the page gives them.
import { createContext, type ReactNode } from "react";

export interface AddInvestmentParts {
  /** The form of a new account of that type; `onCreated` gets its id, `cancel` is its Cancel button. */
  newAccount: (props: {
    type: "investment" | "crypto";
    onCreated: (id: string) => void;
    cancel: ReactNode;
  }) => ReactNode;
  /** «Add pension fund» inside the dialog: `onBack` to the choices, `onDirty` while something is typed. */
  newFund: (props: { onBack: () => void; onDirty: (dirty: boolean) => void }) => ReactNode;
}

/** Without a page that gives them (a test), «New account» is not offered and «Pension fund» is a page. */
export const AddInvestmentPartsContext = createContext<AddInvestmentParts | null>(null);
