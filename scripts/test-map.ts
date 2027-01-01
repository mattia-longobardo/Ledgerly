// scripts/test-map.ts — which tests a changed file starts (docs/testing.md; `test-policy` "Choose the checks from the work diff", "Write modular tests", "Release: test only the changed modules").
//
// The map is data: `MODULES` (changed files → module → its integration tests, its E2E flows and the
// modules that use it), `FLOWS` (one E2E flow → its folder `tests/e2e/<flow>/`: the specs of its
// journeys and its pieces of the checks every flow has) and `CRITICAL` (shared code: the full suite). `scripts/test-select.ts` reads a diff with
// it; `tools/test-map.test.ts` holds it to the tree — every file of the repository is in a row or in
// the critical list, every test belongs to a module or a flow, and a module that imports another
// one is in its "Used by". The table of docs/testing.md is printed from here.
//
// A pattern is a path with `*` (inside one folder) and `**` (any depth). Nothing else is special.

export interface Module {
  id: string;
  /** The changed files that select this module. */
  files: string[];
  /** What `sh scripts/test-integration.sh` takes to run this module's integration tests alone. */
  integration?: string[];
  /** The module's own E2E flows. */
  flows?: string[];
  /**
   * What else runs when the module changes: the id of a module that imports it, `e2e:<flow>`,
   * `integration:*` (every integration test), `e2e:*` (the specs of every flow) and `perf` (the
   * times of `npm run perf`).
   */
  usedBy?: string[];
}

export interface Flow {
  /** The flow's folder too: `tests/e2e/<id>/`. */
  id: string;
  /** The specs of the flow's own journeys, in its folder, without `.spec.ts`. */
  specs: string[];
  /** Its pieces of the checks every flow has (`CROSS_CUTTING`), in its folder, without `.spec.ts`. */
  screens?: string[];
}

/**
 * The checks every flow has a piece of: the layout and accessibility of its screens, the keyboard,
 * the phone. Their engines are in `tests/e2e/_shared/`.
 */
export const CROSS_CUTTING = ["a11y", "keyboard", "mobile"];

export const FLOWS: Flow[] = [
  {
    id: "accounts",
    specs: ["accounts", "currency", "account-switch", "overview-accounts", "before-opening"],
    screens: ["a11y", "keyboard"],
  },
  {
    id: "transactions",
    specs: [
      "edit-dialog",
      "expenses",
      "giroconti",
      "manual-movement",
      "manual-send",
      "manual-transfer",
      "wide",
    ],
    screens: CROSS_CUTTING,
  },
  {
    id: "categories",
    specs: ["categories", "review", "source-categories", "rules", "history"],
    screens: ["a11y", "keyboard"],
  },
  { id: "budgets", specs: ["budgets"], screens: ["a11y", "mobile"] },
  { id: "pockets", specs: ["pockets"], screens: ["a11y", "mobile"] },
  { id: "subscriptions", specs: ["subscriptions"], screens: ["a11y", "mobile"] },
  { id: "interests", specs: ["interests"], screens: ["a11y"] },
  {
    id: "funds",
    specs: [
      "funds",
      "funds-detail",
      "funds-home",
      "funds-new",
      "funds-payslip",
      "funds-settings",
      "funds-tabs",
    ],
    screens: CROSS_CUTTING,
  },
  {
    id: "investments",
    specs: [
      "investments",
      "investments-home",
      "investments-service",
      "investments-groups",
      "investments-chart",
      "portfolio",
      "plans",
      "legs",
      "edit-operation",
      "screens",
    ],
    screens: ["a11y", "keyboard"],
  },
  { id: "payroll", specs: ["payroll", "manual"], screens: ["a11y"] },
  { id: "timeoff", specs: ["timeoff", "holidays"], screens: CROSS_CUTTING },
  {
    id: "connections",
    specs: ["connections", "plugins", "plugin-states", "schedule", "bank-schedule"],
    screens: ["a11y"],
  },
  { id: "auth", specs: ["auth", "two-factor", "preferences"], screens: ["a11y"] },
  { id: "admin", specs: ["admin"], screens: ["a11y"] },
  { id: "api", specs: ["security", "mcp"] },
  { id: "shell", specs: ["install", "legal"], screens: CROSS_CUTTING },
  { id: "addons", specs: ["addons", "hide-amounts", "welcome"], screens: ["a11y", "keyboard"] },
  // Every screen of every flow: the common interface, or an engine of the checks, changed.
  { id: "screens", specs: [] },
];

/** The flows whose seed (scripts/seed-e2e/<flow>.ts) seeds their users alone. */
const SEEDED_ALONE = [
  "accounts",
  "categories",
  "budgets",
  "pockets",
  "subscriptions",
  "interests",
  "funds",
  "timeoff",
  "connections",
  "payroll",
];

const page = (name: string) => `apps/web/src/app/(app)/${name}/**`;

export const MODULES: Module[] = [
  // ——— Domain modules, each with its pages ———
  {
    id: "accounts",
    files: [
      "apps/web/src/modules/accounts/**",
      "packages/domain/src/modules/accounts/**",
      page("accounts"),
      "apps/web/src/app/(app)/page.tsx",
      "apps/web/src/app/(app)/overview-screen.tsx",
      "packages/domain/src/platform/iban*",
    ],
    integration: [
      "apps/web/src/modules/accounts",
      "packages/domain/src/modules/accounts",
      "apps/web/src/app/(app)/accounts",
    ],
    flows: ["accounts"],
    usedBy: [
      "e2e:addons",
      "transactions",
      "budgets",
      "funds",
      "interests",
      "investments",
      "pockets",
      "subscriptions",
      "api",
      "jobs",
      "export",
      "connections",
      "e2e:connections",
      "e2e:transactions",
      "e2e:investments",
      "e2e:funds",
      "e2e:api",
      "e2e:categories",
      "e2e:interests",
      "admin",
      "categories",
      "fx",
    ],
  },
  {
    id: "transactions",
    files: [
      "apps/web/src/modules/transactions/**",
      "packages/domain/src/modules/transactions/**",
      page("expenses"),
      "test/fixtures/categories/**",
    ],
    integration: [
      "apps/web/src/modules/transactions",
      "packages/domain/src/modules/transactions",
      "apps/web/src/app/(app)/expenses",
    ],
    flows: ["transactions", "categories"],
    usedBy: [
      "categories",
      "subscriptions",
      "connections",
      "budgets",
      "interests",
      "jobs",
      "accounts",
      "funds",
      "investments",
      "pockets",
      "api",
      "export",
      "e2e:connections",
      "e2e:interests",
      "e2e:accounts",
      "e2e:subscriptions",
      "admin",
      "e2e:api",
    ],
  },
  {
    id: "categories",
    files: [page("settings/finance"), page("settings/finance/rules")],
    integration: ["apps/web/src/app/(app)/settings/finance"],
    flows: ["categories"],
    // A source's categories are drawn on the source's page (rewrite plan N7.2); the page of the
    // categories in Expenses calls its Server Actions (N3.2, N3.3). The API's tests read its notes of a source.
    usedBy: ["api", "connections", "e2e:connections", "e2e:transactions"],
  },
  {
    id: "budgets",
    files: ["apps/web/src/modules/budgets/**", "packages/domain/src/modules/budgets/**", page("budgets")],
    integration: ["apps/web/src/modules/budgets", "packages/domain/src/modules/budgets"],
    flows: ["budgets"],
    usedBy: [
      "jobs",
      "categories",
      "export",
      "api",
      "accounts",
      "e2e:categories",
      "e2e:accounts",
      "e2e:transactions",
    ],
  },
  {
    id: "pockets",
    files: ["apps/web/src/modules/pockets/**", "packages/domain/src/modules/pockets/**", page("pockets")],
    integration: ["apps/web/src/modules/pockets", "packages/domain/src/modules/pockets"],
    flows: ["pockets"],
    // "Move to another section" counts the expenses a pocket uses (N3.3).
    usedBy: [
      "e2e:interests",
      "export",
      "jobs",
      "accounts",
      "api",
      "categories",
      "e2e:accounts",
      "e2e:shell",
      "e2e:categories",
      // A bank's reading moves the pocket of a pending movement to its booked one (PERS-957).
      "connections",
      "e2e:connections",
    ],
  },
  {
    id: "subscriptions",
    files: [
      "apps/web/src/modules/subscriptions/**",
      "packages/domain/src/modules/subscriptions/**",
      page("subscriptions"),
    ],
    integration: ["apps/web/src/modules/subscriptions", "packages/domain/src/modules/subscriptions"],
    flows: ["subscriptions"],
    // "Move to another section" counts the charges of a subscription (N3.3). A purchase plan's linked
    // debit leaves the suggestions (R5d).
    usedBy: [
      "export",
      "jobs",
      "accounts",
      "api",
      "categories",
      "investments",
      "e2e:accounts",
      "e2e:shell",
      "e2e:categories",
    ],
  },
  {
    id: "interests",
    files: [
      "apps/web/src/modules/interests/**",
      "packages/domain/src/modules/interests/**",
      "apps/web/src/app/interest-credit.ts",
      page("interests"),
    ],
    integration: ["apps/web/src/modules/interests", "packages/domain/src/modules/interests"],
    flows: ["interests"],
    // "Move to another section" asks whether a rule posts under the category (N3.3). "Turn off" a
    // source stops the rules that publish to it (N7.3).
    usedBy: [
      "api",
      "connections",
      "pockets",
      "export",
      "jobs",
      "accounts",
      "categories",
      "e2e:accounts",
      "e2e:connections",
      "e2e:categories",
    ],
  },
  {
    id: "funds",
    files: ["apps/web/src/modules/funds/**", "packages/domain/src/modules/funds/**", page("funds")],
    integration: ["apps/web/src/modules/funds", "packages/domain/src/modules/funds"],
    flows: ["funds"],
    usedBy: ["payroll", "export", "jobs", "accounts", "api", "e2e:accounts", "e2e:shell", "e2e:investments"],
  },
  {
    id: "investments",
    files: [
      "apps/web/src/modules/investments/**",
      "packages/domain/src/modules/investments/**",
      page("investments"),
      "packages/domain/src/platform/integrations/investments/**",
      "packages/domain/src/platform/integrations/ccxt/**",
      "packages/domain/src/platform/integrations/etoro/**",
      "test/fixtures/investments/**",
    ],
    integration: ["apps/web/src/modules/investments", "packages/domain/src/modules/investments"],
    flows: ["investments"],
    usedBy: [
      "funds",
      "connections",
      "api",
      "accounts",
      "export",
      "jobs",
      "e2e:connections",
      "e2e:accounts",
      "e2e:api",
    ],
  },
  {
    // The read model of Investments (R5b): pure, no module imports it; `apps/api` composes it.
    id: "portfolio",
    files: ["packages/domain/src/modules/portfolio/**"],
    usedBy: ["api", "investments", "e2e:investments", "e2e:accounts"],
  },
  {
    // The registry of instruments and their daily prices (R5d): investments reads it through its entry.
    id: "instruments",
    files: ["packages/domain/src/modules/instruments/**"],
    integration: ["packages/domain/src/modules/instruments"],
    usedBy: ["investments", "connections", "api", "jobs", "e2e:investments"],
  },
  {
    id: "payroll",
    files: [
      "apps/web/src/modules/payroll/**",
      "packages/domain/src/modules/payroll/**",
      page("payroll"),
      "test/fixtures/payroll/**",
    ],
    integration: ["apps/web/src/modules/payroll", "packages/domain/src/modules/payroll"],
    flows: ["payroll"],
    usedBy: ["funds", "timeoff", "export", "imports", "jobs", "e2e:funds", "api"],
  },
  {
    id: "imports",
    files: [
      "apps/web/src/modules/imports/**",
      "packages/domain/src/modules/imports/**",
      "apps/web/src/app/document-kinds.ts",
    ],
    integration: ["apps/web/src/modules/imports", "packages/domain/src/modules/imports"],
    usedBy: ["payroll", "funds", "api", "export", "jobs", "e2e:payroll", "e2e:api"],
  },
  {
    id: "timeoff",
    files: [
      "apps/web/src/modules/timeoff/**",
      "packages/domain/src/modules/timeoff/**",
      page("timeoff"),
      "apps/web/src/platform/holidays/**",
      "packages/domain/src/platform/holidays/**",
      "test/fixtures/holidays.ts",
    ],
    integration: [
      "apps/web/src/modules/timeoff",
      "packages/domain/src/modules/timeoff",
      "apps/web/src/platform/holidays",
      "packages/domain/src/platform/holidays",
    ],
    flows: ["timeoff"],
    usedBy: ["connections", "export", "jobs", "e2e:connections", "api", "payroll"],
  },
  {
    id: "users",
    files: [
      "apps/web/src/modules/users/**",
      "packages/domain/src/modules/users/**",
      "apps/web/src/app/(auth)/**",
      page("settings/profile"),
      page("settings/security"),
      page("settings/users"),
    ],
    integration: [
      "apps/web/src/modules/users",
      "packages/domain/src/modules/users",
      "apps/web/src/app/(app)/settings/profile",
      "apps/web/src/app/(app)/settings/security",
      "apps/web/src/app/(app)/settings/users",
    ],
    flows: ["auth", "admin"],
    usedBy: ["integration:*", "e2e:timeoff", "e2e:addons"],
  },

  // ——— Platform services ———
  {
    id: "connections",
    files: [
      "apps/web/src/platform/integrations/*",
      "packages/domain/src/platform/integrations/*",
      "packages/domain/src/platform/plugins/**",
      "packages/plugin-contract/**",
      "packages/plugin-host/**",
      "packages/domain/src/platform/plugin-config*",
      "plugins/**",
      "apps/egress/**",
      "scripts/plugins-catalog.ts",
      "scripts/plugins-check.sh",
      "tools/plugin-catalog.test.ts",
      page("banks"),
      page("settings/plugins"),
      "apps/web/src/app/plugin-wiring.ts",
      "apps/web/src/app/api/v1/plugins/**",
      "test/fixtures/plugins/**",
      "test/fixtures/wallet/**",
      "test/fixtures/trek/**",
      "test/fixtures/providers.ts",
    ],
    integration: [
      "apps/web/src/platform/integrations",
      "packages/domain/src/platform/integrations",
      "packages/plugin-host/src",
      "packages/domain/src/platform/plugins",
      "apps/web/src/app/(app)/banks",
      "apps/web/src/app/(app)/settings/plugins",
    ],
    flows: ["connections"],
    usedBy: [
      "api",
      "e2e:api",
      "accounts",
      "transactions",
      "jobs",
      "investments",
      "interests",
      "timeoff",
      "categories",
      "admin",
      "e2e:accounts",
      "e2e:transactions",
      "e2e:investments",
      "e2e:admin",
      "e2e:timeoff",
      "e2e:categories",
      "e2e:interests",
      "users",
    ],
  },
  {
    id: "api",
    files: [
      "apps/api/**",
      "apps/web/src/platform/api/**",
      "apps/web/src/platform/mcp/**",
      "apps/web/src/app/api/v1/[[...route]]/**",
      "apps/web/src/app/api/mcp/**",
      "apps/web/src/app/.well-known/**",
      "tools/baselines.itest.ts",
      "baselines/numbers/**",
      "baselines/contract/**",
    ],
    integration: ["apps/web/src/platform/api", "apps/web/src/platform/mcp", "tools/baselines.itest.ts"],
    flows: ["api"],
    // `apps/api` serves the routes of users, settings and accounts (R2): their tests run with it.
    usedBy: [
      "investments",
      "jobs",
      "accounts",
      "transactions",
      "budgets",
      "pockets",
      "subscriptions",
      "timeoff",
      "interests",
      "payroll",
      "imports",
      "funds",
      "admin",
      "categories",
      "connections",
      "users",
      "export",
      "e2e:accounts",
      "e2e:admin",
      "e2e:auth",
      "e2e:categories",
      "e2e:connections",
      "perf",
      "e2e:transactions",
      "e2e:investments",
    ],
  },
  {
    id: "jobs",
    files: [
      "apps/web/src/platform/jobs/**",
      "packages/domain/src/platform/jobs/**",
      "packages/domain/src/platform/limits/**",
      "apps/web/src/app/worker.ts",
      "apps/worker/**",
      "test/fixtures/embeddings/**",
      "tools/convert-embeddings.test.ts",
      "apps/web/src/app/api/health/**",
      "apps/web/src/app/api/metrics/**",
    ],
    integration: ["apps/web/src/platform/jobs", "packages/domain/src/platform/jobs", "apps/worker/src"],
    usedBy: [
      "integration:*",
      "e2e:connections",
      "e2e:admin",
      "e2e:accounts",
      "e2e:categories",
      "e2e:transactions",
      "e2e:investments",
    ],
  },
  {
    id: "admin",
    files: [
      "packages/domain/src/platform/settings/**",
      page("settings/server"),
      "apps/web/src/platform/backup/**",
      "apps/web/src/platform/reports/**",
    ],
    integration: [
      "packages/domain/src/platform/settings",
      "apps/web/src/platform/backup",
      "apps/web/src/platform/reports",
      "apps/web/src/app/(app)/settings/server",
    ],
    flows: ["admin"],
    usedBy: [
      "payroll",
      "jobs",
      "api",
      "export",
      "accounts",
      "users",
      "e2e:payroll",
      "e2e:auth",
      "e2e:api",
      "e2e:accounts",
    ],
  },
  {
    id: "export",
    files: ["apps/web/src/platform/export/**", page("settings/data")],
    integration: ["apps/web/src/platform/export", "apps/web/src/app/(app)/settings/data"],
    flows: ["api"],
    usedBy: ["subscriptions", "jobs", "admin", "e2e:admin", "e2e:subscriptions"],
  },
  {
    id: "storage",
    files: ["packages/domain/src/platform/storage*"],
    integration: [
      "packages/domain/src/platform/storage.itest.ts",
      "packages/domain/src/platform/storage-ensure-bucket.itest.ts",
    ],
    usedBy: ["imports", "payroll", "api", "timeoff", "users", "admin", "funds", "export"],
  },

  // ——— Cross-cutting rows: a file here is also in the row of its module ———
  {
    id: "data",
    files: [
      "drizzle/**",
      "packages/domain/src/**/schema.ts",
      "packages/domain/src/**/schema/*.ts",
      "packages/domain/src/platform/db/**",
    ],
    integration: ["packages/domain/src/platform/db"],
    usedBy: ["integration:*", "perf"],
  },
  {
    id: "fx",
    files: ["apps/web/src/platform/fx/**", "packages/domain/src/platform/fx/**"],
    integration: ["apps/web/src/platform/fx", "packages/domain/src/platform/fx"],
    usedBy: [
      "integration:*",
      "perf",
      "e2e:accounts",
      "e2e:investments",
      "e2e:funds",
      "e2e:admin",
      "e2e:auth",
      "e2e:addons",
    ],
  },
  {
    id: "queries",
    files: [
      "apps/web/src/**/queries.ts",
      "packages/domain/src/**/queries.ts",
      "packages/domain/src/**/*-queries.ts",
    ],
    usedBy: ["perf", "e2e:connections", "e2e:transactions", "payroll"],
  },
  {
    id: "shared-domain",
    files: [
      "packages/domain/src/modules/accounts/service/**",
      "packages/domain/src/modules/accounts/queries/**",
      "packages/domain/src/modules/accounts/rules/**",
      "packages/domain/src/modules/transactions/service/**",
      "packages/domain/src/modules/transactions/queries/**",
      "packages/domain/src/modules/transactions/rules/**",
      "packages/domain/src/platform/integrations/service/**",
      "packages/domain/src/platform/integrations/rules.ts",
    ],
    usedBy: [
      "e2e:budgets",
      "e2e:subscriptions",
      "integration:*",
      "e2e:accounts",
      "e2e:transactions",
      "e2e:categories",
      "e2e:connections",
      "e2e:funds",
      "e2e:interests",
      "e2e:investments",
      "e2e:pockets",
      "e2e:timeoff",
      "e2e:api",
    ],
  },
  {
    id: "interface",
    files: [
      "apps/web/src/ui/**",
      "apps/web/src/app/layout.tsx",
      "apps/web/src/app/(app)/layout.tsx",
      "apps/web/src/app/(app)/app-shell.tsx",
      "apps/web/src/app/(app)/settings/layout.tsx",
      "apps/web/src/app/(app)/settings/page.tsx",
      "apps/web/src/app/globals.css",
      "packages/design-tokens/**",
      "packages/ui/**",
      "packages/api-client/**",
      "apps/static/**",
      "apps/web/src/platform/route.ts",
      "apps/web/src/platform/router.tsx",
      "apps/web/src/platform/writes.ts",
      "apps/web/src/platform/api-read.ts",
      "apps/web/src/platform/say.ts",
      "apps/web/src/platform/category-options.ts",
      "scripts/tokens.ts",
      "apps/web/src/app/error.tsx",
      "apps/web/src/app/global-error.tsx",
      "apps/web/src/app/not-found.tsx",
      "apps/web/src/app/boundaries.test.tsx",
      "apps/web/src/platform/theme*",
    ],
    usedBy: ["e2e:screens", "e2e:transactions", "e2e:shell"],
  },
  {
    id: "shell",
    files: [
      "apps/web/src/app/(legal)/**",
      "apps/web/src/app/manifest.webmanifest/**",
      "apps/web/src/app/*.png",
      "apps/web/src/app/icon.svg",
      "apps/web/src/app/favicon.ico",
      "scripts/icons.mjs",
      // Each release adds its own entries here: the shell's screens show them.
      "apps/web/src/app/(app)/navigation*",
      "apps/web/src/app/(app)/palette-commands*",
    ],
    flows: ["shell"],
    usedBy: ["e2e:addons"],
  },
  // R5a and R5e: the Addons, what turns an addon's pages off, «To do», Alerts, «Hide amounts», the
  // first start and the person's country.
  {
    id: "addons",
    files: [
      page("settings/addons"),
      page("settings/notifications"),
      "apps/web/src/app/(app)/addon-layout.tsx",
      "apps/web/src/app/(app)/addons-context.tsx",
      "apps/web/src/app/(app)/todo-card*",
      "apps/web/src/app/(app)/settings/profile/hide-amounts*",
      "packages/ui/src/hidden-amounts*",
      "apps/web/src/app/(start)/**",
      "apps/web/src/app/(app)/settings/profile/country-form*",
      "apps/web/src/platform/country*",
    ],
    flows: ["addons"],
    usedBy: ["e2e:screens", "e2e:interests"],
  },
  { id: "perf", files: ["scripts/perf-*", "baselines/performance.json"], usedBy: ["perf"] },
  // The seed gives every flow its users and its data. Each release adds a user for its own flow:
  // the journeys of every flow run, and the screens of the changed modules only.
  {
    id: "e2e-data",
    files: [
      "scripts/seed-e2e.ts",
      "scripts/seed-e2e/common.ts",
      "scripts/seed-e2e/users.ts",
      "tests/e2e/_shared/env.ts",
      "tests/e2e/_shared/leave-days.ts",
      "tools/e2e-secrets.test.ts",
      "tools/e2e-seed.itest.ts",
    ],
    integration: ["tools/e2e-seed.itest.ts"],
    usedBy: ["e2e:*"],
  },
  // The days of the Time off seed, checked on dates near the turn of the year.
  { id: "seed-timeoff-days", files: ["tools/e2e-timeoff-days.test.ts"], flows: ["timeoff"] },
  // The `layout` user, whom every flow's screens are measured on.
  { id: "seed-layout", files: ["scripts/seed-e2e/layout.ts"], flows: ["screens"], usedBy: ["e2e:*"] },
  // The seed of a flow (scripts/seed-e2e/<flow>.ts) runs the folder of the flow, and the folders of
  // the flows whose users it seeds too.
  {
    id: "seed-investments",
    files: ["scripts/seed-e2e/investments.ts"],
    flows: ["investments", "connections"],
  },
  {
    id: "seed-transactions",
    files: ["scripts/seed-e2e/transactions.ts"],
    flows: ["transactions", "categories"],
  },
  // The users of the plugins' states (H56): one per column of the matrix of the plugins' section.
  { id: "seed-plugins", files: ["scripts/seed-e2e/plugins.ts"], flows: ["connections"] },
  // The engines of the checks every flow has: every flow's piece of them runs.
  {
    id: "screen-checks",
    files: ["tests/e2e/_shared/a11y.ts", "tests/e2e/_shared/keyboard.ts"],
    flows: ["screens"],
  },

  // ——— Files with no test of their own beyond the checks that always run ———
  {
    id: "tooling",
    files: [
      "scripts/release.sh",
      "scripts/release-dump.sh",
      "scripts/numbers-*",
      "scripts/snapshot-format.ts",
      "scripts/on-homelab.sh",
      "scripts/preview-on-test.sh",
      "scripts/full-suite.sh",
      "scripts/create-*",
      "scripts/plugin-probe.ts",
      "scripts/modularity.ts",
      "scripts/duplication.ts",
      "scripts/assertions-diff.ts",
      "scripts/source-graph.ts",
      "scripts/unused-exports.ts",
      "scripts/cleanliness.ts",
      "scripts/packages.ts",
      "baselines/exports.json",
      "scripts/cleanliness-rules.json",
      "baselines/cleanliness.json",
      "scripts/test-map.ts",
      "scripts/test-select.ts",
      "tools/architecture.test.ts",
      "tools/cleanliness.test.ts",
      "tools/tooling.test.ts",
      "tools/release-script.test.ts",
      "tools/web-env.test.ts",
      "tools/test-map.test.ts",
      "tools/contract.test.ts",
      "tools/messages.test.ts",
      "tools/glossary.test.ts",
      "tools/server-actions.test.ts",
      "scripts/server-actions.ts",
      "baselines/server-actions.json",
      "scripts/message-keys.ts",
      "scripts/openapi.ts",
      "baselines/modularity.json",
      "baselines/duplication.json",
      "baselines/assertions-exceptions.json",
      "eslint.config.mjs",
      ".prettierrc.json",
      ".prettierignore",
      ".gitignore",
    ],
  },
  {
    id: "docs",
    files: ["docs/**", "*.md", "LICENSE", ".env.example", "tests/shots/**", "playwright.shots.config.ts"],
  },
  // Where a fund is since R5b, which the specs of `funds` share.
  { id: "funds-place", files: ["tests/e2e/_shared/funds.ts"], flows: ["funds"] },
  // The link from an Investments or a Funds row to its leg in Expenses (PERS-651).
  {
    id: "leg-link",
    files: ["apps/web/src/platform/leg-link.tsx"],
    usedBy: ["e2e:investments", "e2e:funds"],
  },
  // ——— Out of the critical list: their "Used by" is the rows that import them (PERS-819) ———
  // The contract of one domain (packages/api-contract/src/<domain>/): the screens that call its
  // routes, `apps/api` that serves them (module `api`), and the contract's folders that import it.
  {
    id: "contract-accounts",
    // funds/shared.ts and investments/portfolio.ts, shared.ts: accounts/ imports them.
    files: [
      "packages/api-contract/src/accounts/**",
      "packages/api-contract/src/funds/shared.ts",
      "packages/api-contract/src/investments/portfolio.ts",
      "packages/api-contract/src/investments/shared.ts",
    ],
    usedBy: [
      "accounts",
      "api",
      "categories",
      "connections",
      "funds",
      "investments",
      "transactions",
      "e2e:accounts",
      "e2e:api",
      "e2e:categories",
      "e2e:connections",
      "e2e:funds",
      "e2e:interests",
      "e2e:investments",
      "e2e:transactions",
    ],
  },
  {
    id: "contract-budgets",
    files: ["packages/api-contract/src/budgets/**"],
    usedBy: ["budgets", "api", "categories", "transactions", "e2e:budgets", "e2e:categories", "e2e:api"],
  },
  {
    id: "contract-funds",
    files: ["packages/api-contract/src/funds/**"],
    usedBy: ["funds", "api", "e2e:funds", "e2e:api"],
  },
  {
    id: "contract-imports",
    files: ["packages/api-contract/src/imports/**"],
    usedBy: ["imports", "api", "payroll", "e2e:api"],
  },
  {
    id: "contract-interests",
    files: ["packages/api-contract/src/interests/**"],
    usedBy: ["interests", "api", "e2e:interests", "e2e:connections", "e2e:api"],
  },
  {
    id: "contract-investments",
    files: ["packages/api-contract/src/investments/**"],
    usedBy: ["investments", "api", "e2e:investments", "e2e:api"],
  },
  {
    id: "contract-payroll",
    // payroll/shared.ts: funds/ imports it.
    files: ["packages/api-contract/src/payroll/**"],
    usedBy: ["payroll", "api", "funds", "e2e:payroll", "e2e:funds", "e2e:api"],
  },
  {
    id: "contract-pockets",
    files: ["packages/api-contract/src/pockets/**"],
    usedBy: ["pockets", "api", "interests", "e2e:pockets", "e2e:api"],
  },
  {
    id: "contract-subscriptions",
    files: ["packages/api-contract/src/subscriptions/**"],
    usedBy: ["subscriptions", "api", "e2e:subscriptions", "e2e:api"],
  },
  {
    id: "contract-timeoff",
    // timeoff/shared.ts: payroll/ imports it.
    files: ["packages/api-contract/src/timeoff/**"],
    usedBy: ["timeoff", "api", "payroll", "funds", "e2e:timeoff", "e2e:payroll", "e2e:funds", "e2e:api"],
  },
  {
    id: "contract-transactions",
    files: ["packages/api-contract/src/transactions/**"],
    usedBy: [
      "transactions",
      "api",
      "accounts",
      "categories",
      "e2e:transactions",
      "e2e:accounts",
      "e2e:categories",
      "e2e:api",
    ],
  },
  // A file of packages/domain/src/shared/ that few modules import.
  {
    id: "shared-cash-legs",
    files: ["packages/domain/src/shared/cash-legs*"],
    usedBy: ["funds", "investments", "transactions"],
  },
  {
    id: "shared-collections",
    files: ["packages/domain/src/shared/collections*"],
    usedBy: ["accounts", "pockets", "subscriptions", "transactions"],
  },
  {
    id: "shared-country",
    files: ["packages/domain/src/shared/country*"],
    usedBy: ["api", "payroll", "timeoff", "users"],
  },
  // A table's schema imports it: every integration test, as for a schema.
  {
    id: "shared-fees",
    files: ["packages/domain/src/shared/fees*"],
    usedBy: ["integration:*", "funds", "e2e:funds"],
  },
  {
    id: "shared-inputs",
    files: ["packages/domain/src/shared/inputs*"],
    usedBy: [
      "accounts",
      "funds",
      "interests",
      "investments",
      "pockets",
      "subscriptions",
      "timeoff",
      "transactions",
    ],
  },
  {
    id: "shared-returns",
    files: [
      "packages/domain/src/shared/period*",
      "packages/domain/src/shared/returns*",
      "packages/domain/src/shared/return-*",
    ],
    usedBy: ["funds", "investments"],
  },
  // A fixture of test/ that few modules' tests import (the integration tests, the seeds, the times).
  {
    id: "fixture-bank-plugin",
    files: ["test/bank-plugin.ts"],
    usedBy: ["api", "connections", "e2e:connections"],
  },
  { id: "fixture-clock", files: ["test/clock.ts"], usedBy: ["investments", "jobs"] },
  // Unit tests only: they always run.
  { id: "fixture-color-scheme", files: ["test/color-scheme.ts"] },
  { id: "fixture-documents", files: ["test/documents.ts"], usedBy: ["payroll"] },
  { id: "fixture-zip", files: ["test/zip.ts"], usedBy: ["export"] },
  // The reference users of Funds and Investments, with their seeds (scripts/seed-e2e/layout.ts too).
  {
    id: "fixture-funds",
    files: ["test/funds.ts", "test/funds-reference.ts"],
    usedBy: ["accounts", "api", "export", "funds", "investments", "payroll", "perf", "e2e:*"],
  },
  {
    id: "fixture-investments",
    files: ["test/investments.ts", "test/reference-user.ts"],
    usedBy: ["api", "connections", "investments", "perf", "e2e:connections", "e2e:investments"],
  },
  {
    id: "fixture-leave-types",
    files: ["test/leave-types.ts"],
    usedBy: ["api", "connections", "payroll", "timeoff", "perf", "e2e:*"],
  },
  // A changed file of a flow's folder starts the whole folder: its journeys and its screens.
  ...FLOWS.filter((flow) => flow.id !== "screens").map((flow) => ({
    id: `spec-${flow.id}`,
    files: [
      `tests/e2e/${flow.id}/**`,
      ...(SEEDED_ALONE.includes(flow.id) ? [`scripts/seed-e2e/${flow.id}.ts`] : []),
    ],
    flows: [flow.id],
  })),
];

/** Shared code: a changed file here starts the full suite (`test-policy` "Fixed rules", point 2). */
export const CRITICAL: { files: string[]; why: string }[] = [
  {
    why: "build, runtime and test configuration",
    files: [
      "package.json",
      "packages/*/package.json",
      "package-lock.json",
      ".npmrc",
      "Dockerfile",
      ".dockerignore",
      // The embedding model of the categories (R6): converted and copied by the Dockerfile.
      "scripts/convert-embeddings.ts",
      "models/**",
      "entrypoint.sh",
      "docker-compose.yml",
      "apps/web/next.config.ts",
      "apps/web/package.json",
      "apps/api/package.json",
      "apps/web/tsconfig.json",
      "apps/web/postcss.config.mjs",
      "tsconfig.json",
      "drizzle.config.ts",
      "vitest.config.ts",
      "playwright.config.ts",
      "playwright.preview.config.ts",
      "scripts/copy-pdfjs.mjs",
      "scripts/migrate.ts",
      "scripts/test-integration.sh",
      "apps/web/src/global.d.ts",
      "Makefile",
    ],
  },
  {
    why: "every request passes here",
    files: [
      "apps/web/src/proxy*",
      "apps/web/src/instrumentation*",
      "packages/domain/src/platform/env*",
      "packages/domain/src/platform/context.ts",
      "apps/web/src/platform/auth/**",
      "packages/domain/src/platform/auth/**",
      "apps/web/src/app/api/auth/**",
      "apps/web/src/app/api/web/**",
      "apps/web/src/app/api/v1/originals/**",
      "apps/web/src/app/api/invite/**",
      "apps/web/src/app/api/export.zip/**",
      "packages/domain/src/platform/db/client.ts",
      "packages/domain/src/platform/db/index.ts",
    ],
  },
  {
    why: "used by almost every module",
    files: [
      // Imported by nearly every file of every module.
      "packages/domain/src/shared/dates*",
      "packages/domain/src/shared/money*",
      "packages/format/**",
      // The contract's core: its index, the routes and the OpenAPI document of every domain, errors,
      // primitives, scopes, session, version (meta), search, add-ons and notifications, and core/.
      // settings/ and the two shared.ts it imports are in every screen and in packages/ui.
      "packages/api-contract/src/*",
      "packages/api-contract/src/core/**",
      "packages/api-contract/src/settings/**",
      "packages/api-contract/src/budgets/shared.ts",
      "packages/api-contract/src/transactions/shared.ts",
      "packages/domain/src/platform/format*",
      "packages/domain/src/platform/ranges.ts",
      "apps/web/src/platform/i18n/**",
      "packages/domain/src/platform/crypto*",
      "packages/domain/src/platform/keyring.ts",
      "packages/domain/src/platform/version.ts",
      "apps/web/src/platform/next-version.ts",
      "packages/domain/src/platform/mail.ts",
      "packages/domain/src/platform/alerts/**",
      "apps/web/src/platform/notifications/**",
      "packages/domain/src/platform/notifications/**",
    ],
  },
  {
    why: "every test stands on it",
    files: [
      "tests/e2e/_shared/helpers.ts",
      "tests/e2e/_shared/global-setup.ts",
      "tests/e2e/_shared/global-teardown.ts",
      "tests/e2e/_shared/homelab.ts",
      "tests/e2e/_shared/origin.ts",
      "tests/e2e/_shared/totp.ts",
      // The database, the users and the fixtures most integration tests stand on, and what
      // vitest.config.ts loads into every run.
      "test/db.ts",
      "test/users.ts",
      "test/fixtures.ts",
      "test/truncate.ts",
      "test/integration-setup.ts",
      "test/setup-dom.ts",
      "test/server-only.ts",
      "test/wiring.ts",
    ],
  },
];

/** The namespace of a message (`messages/*.json`) → the module whose screens show it. */
export const MESSAGES: Record<string, string> = {
  accounts: "accounts",
  overview: "accounts",
  expenses: "transactions",
  budgets: "budgets",
  pockets: "pockets",
  subscriptions: "subscriptions",
  interests: "interests",
  funds: "funds",
  investments: "investments",
  payroll: "payroll",
  timeoff: "timeoff",
  banks: "connections",
  auth: "users",
  legal: "shell",
  notifications: "addons",
  welcome: "addons",
  // What every screen shows is the common interface.
  common: "interface",
  unsaved: "interface",
  nav: "interface",
  shell: "interface",
  errors: "interface",
  // `settings` is read one level down: each section of Settings belongs to a module.
  "settings.title": "interface",
  "settings.tabs": "interface",
  "settings.categories": "categories",
  "settings.labels": "categories",
  "settings.rules": "categories",
  "settings.finance": "categories",
  "settings.integrations": "connections",
  "settings.plugins": "connections",
  "settings.plugin": "connections",
  "settings.banks": "connections",
  "settings.connections": "connections",
  "settings.diagnostics": "connections",
  "settings.account": "users",
  "settings.preferences": "users",
  "settings.signIn": "users",
  "settings.password": "users",
  "settings.twoFactor": "users",
  "settings.sessions": "users",
  "settings.tokens": "users",
  "settings.apiClients": "users",
  "settings.connectedApps": "users",
  "settings.people": "users",
  "settings.jobs": "admin",
  "settings.snapshots": "admin",
  "settings.llm": "admin",
  "settings.maintenance": "admin",
  "settings.oidc": "admin",
  "settings.smtp": "admin",
  "settings.codeMap": "payroll",
  "settings.holidays": "timeoff",
  "settings.exportMine": "export",
  "settings.addons": "addons",
  "settings.notifications": "addons",
  "settings.privacy": "addons",
  "settings.country": "addons",
  "emails.invitation": "users",
  "emails.passwordReset": "users",
  "emails.test": "admin",
  "emails.lowBalance": "accounts",
  "emails.monthlySummary": "admin",
  "emails.budgetNear": "budgets",
  "emails.budgetOver": "budgets",
  "emails.connection": "connections",
};

/** The namespaces of `messages/*.json` that `MESSAGES` reads one level down. */
export const NESTED_MESSAGES = ["settings", "emails"];

// ——— Reading the map —————————————————————————————————————————————————————————————————————————

const patterns = new Map<string, RegExp>();
export function matches(pattern: string, file: string): boolean {
  let regex = patterns.get(pattern);
  if (!regex) {
    const source = pattern
      .replace(/[.+^${}()|[\]\\?]/g, "\\$&")
      .replace(/\*\*\/?/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, ".*");
    regex = new RegExp(`^${source}$`);
    patterns.set(pattern, regex);
  }
  return regex.test(file);
}

export const criticalOf = (file: string) =>
  CRITICAL.find((group) => group.files.some((pattern) => matches(pattern, file)));

export const modulesOf = (file: string) =>
  MODULES.filter((module) => module.files.some((pattern) => matches(pattern, file)));

/**
 * The specs with a test about what differs between the preview and the site (`@site`): they run on
 * the preview with the others, and on the site again, after the deploy. The number is the password sign-ins those tests spend: the site allows 5 a minute to one
 * client, and the `@smoke` tests spend one.
 */
export const SITE_ONLY: Record<string, number> = {
  "auth/auth": 2,
  "auth/two-factor": 2,
  "auth/preferences": 1,
  "shell/mobile": 1,
  "api/security": 0,
  "api/mcp": 0,
  "accounts/currency": 0,
  "investments/investments-service": 0,
  "connections/plugins": 0,
};
/** The password sign-ins one command may spend on the site. */
export const SIGN_INS = 4;

export interface Selection {
  /** Why the full suite runs; empty when the map answers. */
  full: string[];
  /** Module id → the changed files that selected it. */
  modules: Map<string, string[]>;
  /** `"*"` for every integration test, or the paths of the selected modules. */
  integration: "*" | string[];
  /** The flows whose journeys run: the flows of the changed modules and of the modules that use them. */
  flows: string[];
  /** The flows of the changed modules: their whole folder runs, their screens too. */
  screens: string[];
  perf: boolean;
}

/**
 * The tests of a list of changed files. `messages` gives the changed namespaces of
 * `messages/*.json` and `versionOnly` the files whose only change is the version number: both come
 * from the diff itself (`scripts/test-select.ts`), and without them those files are critical.
 */
export function select(
  files: readonly string[],
  diff: { messages?: readonly string[]; versionOnly?: readonly string[] } = {},
): Selection {
  const full: string[] = [];
  const chosen = new Map<string, string[]>();
  const choose = (id: string, file: string) => chosen.set(id, [...(chosen.get(id) ?? []), file]);

  for (const file of files) {
    if (diff.versionOnly?.includes(file)) continue;
    if (/^messages\/[^/]+\.json$/.test(file)) {
      if (!diff.messages) full.push(`${file}: the changed messages are not known`);
      for (const namespace of diff.messages ?? []) {
        const owner = MESSAGES[namespace];
        if (owner) choose(owner, `${file} (${namespace})`);
        else full.push(`${file}: the messages "${namespace}" belong to more than one module`);
      }
      continue;
    }
    const critical = criticalOf(file);
    if (critical) {
      full.push(`${file}: critical, ${critical.why}`);
      continue;
    }
    const rows = modulesOf(file);
    if (rows.length === 0) full.push(`${file}: outside the map`);
    for (const row of rows) choose(row.id, file);
  }

  const byId = new Map(MODULES.map((module) => [module.id, module]));
  const integration = new Set<string>();
  const flows = new Set<string>();
  const screens = new Set<string>();
  let everyIntegration = false;
  let perf = false;
  for (const id of chosen.keys()) {
    const row = byId.get(id)!;
    for (const path of row.integration ?? []) integration.add(path);
    for (const flow of row.flows ?? []) {
      flows.add(flow);
      screens.add(flow);
    }
    for (const user of row.usedBy ?? []) {
      if (user === "integration:*") everyIntegration = true;
      else if (user === "perf") perf = true;
      else if (user === "e2e:*") {
        for (const one of FLOWS) if (one.id !== "screens") flows.add(one.id);
      } else if (user.startsWith("e2e:")) flows.add(user.slice(4));
      else for (const path of byId.get(user)!.integration ?? []) integration.add(path);
    }
  }
  const inOrder = (ids: ReadonlySet<string>) => FLOWS.map((flow) => flow.id).filter((id) => ids.has(id));
  return {
    full,
    modules: chosen,
    integration: everyIntegration ? "*" : [...integration].sort(),
    flows: inOrder(flows),
    // With every screen selected there is nothing left to filter.
    screens: flows.has("screens") ? [] : inOrder(screens),
    perf,
  };
}
