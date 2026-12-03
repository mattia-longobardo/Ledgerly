"use client";

// A service's Connection (docs/design/investments-ux.md §3.6, U3): what the provider gives, row by row,
// in words; the readings with the runs of equal ones folded; the manual corrections; the key; the
// settings. A manual account calls it Settings and has only the corrections and the settings. Always
// «today»: no period here (§2.3). Read from `GET /investments/{accountId}/connection`, the session's only.
import { useTranslations } from "next-intl";
import { investments } from "@ledgerly/api-contract/investments";
import { Banner } from "@ledgerly/ui/banner";
import { useApi } from "@ledgerly/ui/data";
import { Loaded } from "@ledgerly/ui/loaded";
import { SettingsGrid } from "@ledgerly/ui/section";
import type { ServicePage } from "../service/service-view";
import type { Connection } from "./connection-view";
import { CorrectionsCard } from "./corrections-card";
import { KeyCard } from "./key-card";
import { ReadingsCard } from "./readings-card";
import { ReceivedCard } from "./received-card";
import { SettingsCard } from "./settings-card";

function Alerts({ connection }: { connection: Connection }) {
  const text = useTranslations("investments");
  const { warnings } = connection;
  const alerts = [
    warnings.conflicts > 0 && text("warnings.conflict", { count: warnings.conflicts }),
    warnings.pendingZero && text("warnings.pendingZero"),
    warnings.missingPrices > 0 && text("warnings.missingPrices", { count: warnings.missingPrices }),
    warnings.openAdjustments > 0 && text("warnings.openAdjustments", { count: warnings.openAdjustments }),
  ].filter((line) => typeof line === "string");
  if (alerts.length === 0) return null;
  return (
    <Banner tone="warn" testId="connection-alerts" title={text("connection.alerts")}>
      {alerts.join(" · ")}
    </Banner>
  );
}

function ConnectionView({ page, connection }: { page: ServicePage; connection: Connection }) {
  const { sync } = connection;
  return (
    <>
      <Alerts connection={connection} />
      {/* The sections of Settings, as a fund's and an account's (title and description beside the card). */}
      <SettingsGrid>
        {sync && <ReceivedCard page={page} connection={connection} sync={sync} />}
        {sync && <ReadingsCard page={page} connection={connection} />}
        <CorrectionsCard page={page} connection={connection} />
        {sync && <KeyCard page={page} connection={connection} sync={sync} />}
        <SettingsCard page={page} connection={connection} />
      </SettingsGrid>
    </>
  );
}

export function ConnectionTab({ page }: { page: ServicePage }) {
  const read = useApi(investments.getInvestmentConnection, { params: { accountId: page.id } });
  return (
    <Loaded state={read}>{(connection) => <ConnectionView page={page} connection={connection} />}</Loaded>
  );
}
