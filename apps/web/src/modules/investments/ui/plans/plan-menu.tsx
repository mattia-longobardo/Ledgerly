"use client";

// The menu of a plan (R5d; PERS-681 §7; plans UX §3): pause an active plan, end it (asked first).
// «Edit» sits beside it and «Resume» in the banner of a paused plan; an ended plan is read only.
// A basket has no «Record the past instalments» (§10): a past purchase is recorded by hand.
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ActionMenu } from "@ledgerly/ui/menu";
import { setPlanState } from "../../plan-calls";
import { ConfirmAction, useOutcome } from "../dialog-kit";
import type { ServicePage } from "../service/service-view";
import type { Plan } from "./plan-words";

type MenuDialog = "end";

function useItems(page: ServicePage, plan: Plan, open: (dialog: MenuDialog) => void) {
  const text = useTranslations("investments.plans");
  const outcome = useOutcome();
  if (plan.state === "ended") return [];
  const pause = async () => outcome(await setPlanState(page.id, plan.id, "paused"), text("paused"));
  return [
    ...(plan.state === "active" ? [{ label: text("pause"), onSelect: () => void pause() }] : []),
    { label: text("end"), onSelect: () => open("end"), danger: true },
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
  if (open !== "end") return null;
  return (
    <ConfirmAction
      onClose={close}
      title={text("endTitle", { name: plan.name })}
      description={text("endDescription")}
      confirm={text("end")}
      onConfirm={async () => {
        const result = await setPlanState(page.id, plan.id, "ended");
        outcome(result, text("ended"));
        return result.ok;
      }}
    />
  );
}

export function PlanMenu({ page, plan }: { page: ServicePage; plan: Plan }) {
  const text = useTranslations("investments.plans");
  const [open, setOpen] = useState<MenuDialog | null>(null);
  const items = useItems(page, plan, setOpen);
  if (items.length === 0) return null;
  return (
    <>
      <ActionMenu label={text("actions", { name: plan.name })} items={items} />
      <MenuDialogs page={page} plan={plan} open={open} close={() => setOpen(null)} />
    </>
  );
}
