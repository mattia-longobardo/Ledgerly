import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "../../../../../../messages/en.json";
import { type ContributionForm, newContributionForm } from "@domain/modules/funds/forms";
import {
  ContributionButton,
  type ContributionSetup,
  DeleteContributionButton,
  EditContributionButton,
} from "./contribution-dialog";

type Result = { ok: true } | { ok: false; error: string };
const save = vi.fn<(fundId: string, form: ContributionForm) => Promise<Result>>(async () => ({ ok: true }));
const remove = vi.fn<(fundId: string, operationId: string) => Promise<Result>>(async () => ({ ok: true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("../calls", () => ({
  saveContributionAction: (fundId: string, form: ContributionForm) => save(fundId, form),
  deleteContributionAction: (fundId: string, operationId: string) => remove(fundId, operationId),
}));

const m = messages.funds.contribution;
const TODAY = "2026-11-14";

function setup(patch: Partial<ContributionSetup> = {}): ContributionSetup {
  return {
    fundId: "f1",
    fundName: "Fondo Beta",
    today: TODAY,
    format: "en-US",
    defaults: {
      voluntary: newContributionForm("voluntary", TODAY, { fee: "1.50" }),
      payroll: newContributionForm("payroll", TODAY, { fee: "3.00", period: "2026-3" }),
      other: newContributionForm("other", TODAY),
    },
    kind: "payroll",
    hasPayroll: true,
    periods: [
      { value: "2026-4", label: "Q4 2026" },
      { value: "2026-3", label: "Q3 2026" },
    ],
    movements: [{ id: "11111111-1111-4111-8111-111111111111", label: "05 Nov · Example · €100.00" }],
    ...patch,
  };
}

async function open(patch: Partial<ContributionSetup> = {}) {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ContributionButton setup={setup(patch)} label={m.record} />
    </NextIntlClientProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: m.record }));
  return screen.getByRole("dialog", { name: "Record contribution · Fondo Beta" });
}

beforeEach(() => {
  save.mockClear();
  remove.mockClear();
});

/** «Edit» on a voluntary contribution that follows its movement into the fund's account (PERS-821). */
async function openFollowing() {
  const form = {
    ...newContributionForm("voluntary", "2026-11-05", { fee: "1.50" }),
    id: "o1",
    amount: "100",
  };
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <EditContributionButton setup={setup()} form={form} locked follows label="Edit" ariaLabel="Edit it" />
    </NextIntlClientProvider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Edit it" }));
  return screen.getByRole("dialog", { name: m.editTitle });
}

describe("ContributionDialog", () => {
  it("offers no voluntary contribution: it is a transfer into the fund's account (PERS-821)", async () => {
    await open();
    expect(screen.queryByRole("button", { name: m.kinds.voluntary })).not.toBeInTheDocument();
    expect(screen.getByText(m.voluntaryHelp)).toBeInTheDocument();
  });

  it("edits the fee of a voluntary contribution, its day and amount read only as its movement's", async () => {
    await openFollowing();
    expect(screen.getByRole("button", { name: m.kinds.voluntary })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText(m.amount)).toBeDisabled();
    expect(screen.getByLabelText(m.date)).toBeDisabled();
    expect(screen.getByText(m.followsHelp)).toBeInTheDocument();
    expect(screen.queryByLabelText(m.movement)).not.toBeInTheDocument();
    expect(screen.getByTestId("contribution-invested")).toHaveTextContent("98.50");
    await userEvent.click(screen.getByLabelText(m.feeUnknown));
    expect(screen.getByLabelText(m.fee)).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1]).toMatchObject({
      kind: "voluntary",
      amount: "100",
      fee: "",
      feeUnknown: true,
    });
  });

  it("opens on the payslip for a fund fed by the payslip alone, on the oldest period still on its way", async () => {
    await open({ kind: "payroll" });
    expect(screen.getByRole("button", { name: m.kinds.payroll })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(m.payrollHelp)).toBeInTheDocument();
    expect(screen.getByLabelText(m.period)).toHaveValue("2026-3");
    expect(screen.queryByLabelText(m.movement)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: m.save }));
    expect(screen.getByText(m.errors.components)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(messages.funds.fund.contributions.components.tfr), "210");
    await userEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1]).toMatchObject({
      kind: "payroll",
      tfr: "210",
      period: "2026-3",
      fee: "3.00",
    });
  });

  it("has no period to choose in a fund with no payslip source", async () => {
    await open({ hasPayroll: false, periods: [] });
    await userEvent.click(screen.getByRole("button", { name: m.kinds.payroll }));
    expect(screen.queryByLabelText(m.period)).not.toBeInTheDocument();
  });

  it("records an exit as another operation, and a change of compartment with no amount", async () => {
    await open();
    await userEvent.click(screen.getByRole("button", { name: m.kinds.other }));
    expect(screen.getByLabelText(m.operation)).toHaveValue("withdrawal");
    expect(screen.getByText(m.otherHelp)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(m.operation), "switch");
    expect(screen.queryByLabelText(m.amount)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(m.fee), "10");
    await userEvent.click(screen.getByRole("button", { name: m.save }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0][1]).toMatchObject({
      kind: "other",
      classification: "switch",
      amount: "",
      fee: "10",
    });
  });
});

describe("DeleteContributionButton", () => {
  it("asks before it deletes", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DeleteContributionButton
          fundId="f1"
          operationId="o1"
          date="5 Nov 2026"
          label="Delete"
          ariaLabel="Delete the contribution of 5 Nov 2026"
        />
      </NextIntlClientProvider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Delete the contribution of 5 Nov 2026" }));
    expect(remove).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog", { name: m.delete.title });
    expect(dialog).toHaveTextContent("5 Nov 2026");
    await userEvent.click(screen.getByRole("button", { name: m.delete.confirm }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith("f1", "o1"));
  });
});
