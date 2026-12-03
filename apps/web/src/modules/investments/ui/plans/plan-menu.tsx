"use client";

// The menu of a plan (R5d; PERS-681 §7; plans UX §3): pause an active plan, end it (asked first),
// archive it or put it back, delete it (asked first; refused once an execution is confirmed, PERS-834).
// «Edit» sits beside it and «Resume» in the banner of a paused plan.
// A basket has no «Record the past instalments» (§10): a past purchase is recorded by hand.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionMenu } from "@ledgerly/ui/menu";
import { deletePlan, setPlanArchived, setPlanState } from "../../plan-calls";
import { ConfirmAction, useOutcome } from "../dialog-kit";
import type { ServicePage } from "../service/service-view";
import type { Plan } from "./plan-words";

type MenuDialog = "end" | "delete";

function useItems(page: ServicePage, plan: Plan, open: (dialog: MenuDialog) => void) {
  const text = useTranslations("investments.plans");
  const outcome = useOutcome();
  const pause = async () => outcome(await setPlanState(page.id, plan.id, "paused"), text("paused"));
  const archive = async (archived: boolean) =>
    outcome(await setPlanArchived(page.id, plan.id, archived), text(archived ? "archived" : "restored"));
  const live = !plan.archived && plan.state !== "ended";
  return [
    ...(live && plan.state === "active" ? [{ label: text("pause"), onSelect: () => void pause() }] : []),
    ...(live ? [{ label: text("end"), onSelect: () => open("end"), danger: true }] : []),
    plan.archived
      ? { label: text("restore"), onSelect: () => void archive(false) }
      : { label: text("archive"), onSelect: () => void archive(true) },
    { label: text("delete"), onSelect: () => open("delete"), danger: true },
  ];
}

function MenuDialogs({
  page,
  plan,
  open,
  close,
}: {
  page: ServicePage;
  plan: Plan;
  open: MenuDialog | null;
  close: () => void;
}) {
  const text = useTranslations("investments.plans");
  const outcome = useOutcome();
  if (open === null) return null;
  const write =
    open === "end" ? () => setPlanState(page.id, plan.id, "ended") : () => deletePlan(page.id, plan.id);
  return (
    <ConfirmAction
      onClose={close}
      title={text(open === "end" ? "endTitle" : "deleteTitle", { name: plan.name })}
      description={text(open === "end" ? "endDescription" : "deleteDescription")}
      confirm={text(open)}
      onConfirm={async () => {
        const result = await write();
        outcome(result, text(open === "end" ? "ended" : "deleted"));
        return result.ok;
      }}
    />
  );
}

export function PlanMenu({ page, plan }: { page: ServicePage; plan: Plan }) {
  const text = useTranslations("investments.plans");
  const [open, setOpen] = useState<MenuDialog | null>(null);
  const items = useItems(page, plan, setOpen);
  return (
    <>
      <ActionMenu label={text("actions", { name: plan.name })} items={items} />
      <MenuDialogs page={page} plan={plan} open={open} close={() => setOpen(null)} />
    </>
  );
}
