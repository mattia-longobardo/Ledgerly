# API changelog

Changes to `/api/v1` and to the MCP tools (`/api/mcp`). Every change below is additive, a client
written before it keeps working, with one written exception: R5f.2, which removes what R5g and R5b had
deprecated (`apiLevel` and `minClientLevel` 2).

## Unreleased · A fund's paid-in counts only the money a value has seen (additive)

- Funds (`GET /funds`, `GET /funds/{id}` and its tabs, `GET /investments/home`, the export and the
  MCP tools that read them): `paidIn` and `origin` of a period are the contributions its values see,
  the ones the gain is net of. A contribution with no value after it is in `notInValue` until the next
  value; the funds home's `notInValue` includes the funds with no value at all.
- Added `payslipTotals.notDue` (`GET /funds/{id}/contributions`): the payslips accrued and not yet
  due. `payslipTotals` (`worker`, `employer`, `tfr`, `total`) leaves them out.
- `GET /funds/{id}/contributions`: `payslips` of a period are the ones whose transfer to the fund falls
  in it (a payslip no transfer covers yet: its own month). Added `payslipTotals.enrollment`, `other`
  and `contributions`: `total + enrollment + other = contributions`, the register's gross total.
- A payslip quarter with no transfer recorded is `transferred` from its deadline on (it was after the
  tolerance): its estimate counts from that day, and its payslips count on that day. Added
  `payslipTotals.estimated`: the part of `contributions` that is that estimate.

## Unreleased · One allowance for this leave year and the years after

- `PUT /timeoff/types/{id}/allowances/{year}`: a `year` from the current leave year on writes the one
  row of the current leave year, and removes the rows of later years of that type; a closed year keeps
  its own row, as before. The answer is unchanged.
- `GET /timeoff/{year}` (`get_time_off`): `allowances` and `balances[].allowanceMinutes` of the current
  leave year and of a later one are the newest row up to the current leave year; a closed year reads
  only its own row, as before. At the turn of the year the closed year keeps its row and the new year
  starts from it.

## Unreleased · A row's colour in the Investments list (additive)

- Added `color` and `colorIndex` to the rows of `groups` (`GET /investments/home`,
  `GET /investments?include=funds`): the account's own colour, or null for the palette's at
  `colorIndex`, the same as the services and as Accounts draws the account.

## Unreleased · An accumulation plan, and the funds out of the net worth (additive)

- Added the value `accumulation_plan` to `kind` of the rows of `groups` (`GET /investments/home`,
  `GET /investments?include=funds`): a fund that is a PAC. Its row is in `pension_funds`, as before.
- An open fund's row is `inTotal` also when its account is out of the net worth: `total.value` of
  Investments is then above `buckets.investments.total` of `GET /net-worth`.

## Unreleased · A pension fund's gain and return on the home's chart (additive)

- Added `gain` and `rate` to each layer of `chart.funds` of `GET /investments/home`
  (`get_investments_home`): the fund's gain and return of the period, as Funds measures them.

## Unreleased · An investment account takes an IBAN

- `POST /accounts` and `PATCH /accounts/{id}`: an account of type `investment` keeps the `iban` it is
  given (H47 updated on 2026-12-08); `pension` and `crypto` still drop it. `hasIban` of an investment
  account can now be `true`.

## Unreleased · The other party's IBAN, and an account's bank text (additive)

- Added `GET /transactions/{id}/counterparty-iban`: the IBAN of a movement's other party, grouped by
  four, from the bank or from the bank's text; `null` without one. Scope `session` (H45): only the web's
  own session reads it, a token gets 403, and no MCP tool or export has it.
- Added `bankText` to `GET /accounts/{id}` and to the body of `PATCH /accounts/{id}`: the text a bank
  writes for a move to the account when it gives no IBAN (Revolut's "Instant Access Savings"). A move
  from a bank whose text holds it, and that no other rule pairs, becomes a giroconto to that account.

## Unreleased · Subscriptions every up to 120 months (additive)

- `POST` and `PUT /subscriptions`: `every` with `unit` `month` takes a `count` from 1 to 120 (ten
  years), no longer 1 to 24. Weeks stay 1 to 12. `GET /subscriptions` can return such an `every`.

## Unreleased · Archive and delete a purchase plan (additive)

- Added `archived` to each plan of `GET /investments/{accountId}/plans` (`list_investment_plans`) and
  to the body of `PATCH /investments/{accountId}/plans/{planId}`: an archived plan makes no execution
  and is out of «To do»; `false` puts it back.
- Added `DELETE /investments/{accountId}/plans/{planId}` (`204`), for a plan with no confirmed
  execution: its proposals and skipped dates go with it. With a confirmed execution, `409` `conflict`
  with `reason` `has_executions`: the purchases keep their plan, archive it instead. Scope `write`.

## Unreleased · The return of a period is on the money paid in

- `modifiedDietz` (`GET /investments`, `GET /investments/home`, `GET /investments/{accountId}`,
  `list_investments`, `get_investment`, the export) and `rate` of the KPIs and of `GET /funds`: the P&L
  over the value at the start plus the money paid in less the money taken out in the period — the net
  invested the pages show — no longer Modified Dietz. When more went out than in, over the gross money
  put in (`method: "invested"`). Names and shapes stay, so no client breaks; the numbers change.
- The OpenAPI document and the MCP tools describe `modifiedDietz` with this formula, and the summaries of
  `list_investments` and `get_investment` no longer call it Modified Dietz.
- `GET /investments/home` with `group` `all` or `pension_funds`: `pnl.parts` adds the pension funds'
  gain of the period (their market change in `unrealized`, their fees in `fees`) and
  `pnl.modifiedDietz` is the chip's `rate`. Without `group`, and with `stocks_crypto`, as before.
- Same answer: `pnl.openPositions` counts, beside the services' open positions, the pension funds
  whose gain `pnl.parts` sums (one each), so the note under «Unrealized» counts what it adds.

## Unreleased · The times of the prices job (additive)

- Added to each job of `GET /server/jobs`: `schedule`, the rules of a job an admin sets, with
  `timeZone` (the instance's) and `next` (the next run, null with no rule left); null for every job on
  a fixed tier. Today only `instrument-prices` has one; with nothing saved it answers 11:30 and 23:30.
- Added `PUT /server/jobs/{name}/schedule` (`204`; `400` `invalid` with `reason` `schedule`; `404`
  for a job without rules) and `POST /server/jobs/{name}/schedule/preview` (the next runs and the
  problems, as `POST /connections/{id}/schedule/preview`). Scope `admin`.

## Unreleased · A pension fund's voluntary contributions are its account's movements

- `POST /funds/{id}/operations` with `kind` `voluntary`: now `409` `conflict`, `reason` `not_editable`.
  A voluntary contribution is a movement into the fund's account (a giroconto into it in Expenses, or
  what a bank reads; a recurring debit makes the bank's movement that giroconto): the register follows
  it, one `voluntary` operation per movement, with the movement's day and amount. The body keeps its
  shape, so the document only adds; the change of behaviour is the one exception to "additive" here.
- `PATCH /funds/{id}/operations/{operationId}` on a voluntary one that follows a movement: the day and
  the amount stay the movement's, only `fee` and `note` change. `DELETE` on it: `409` `linked` (hide or
  delete the movement in Expenses).
- `legTransactionId` on a register row (`GET /funds/{id}/contributions`): the movement into the fund's
  account the voluntary contribution follows, now of origin `manual` (migration 0088), not
  `investments`. A contribution from the payslip still has none.
- `GET /funds/{id}/contributions`: `setup.defaultKind` is always `payroll`.

## Unreleased · «Da fare» opens the plan (additive)

- Added to the target of `GET /todo` (`page: "investment_plan"`): `planId`, the plan of the item — an
  instalment's plan, or the plan without an amount. Left out for every other target and in
  `GET /notifications`.

## Unreleased · The spending of a plan's execution (additive)

- Added to `GET /investments/{accountId}/plans/{planId}/runs`: `spent` on each execution, what its
  lines buy (the sum of their `spent`, fees outside), null while it has no lines.

## Unreleased · A manual portfolio's money in and out are its account's movements

- `POST` and `PATCH /investments/{accountId}/operations` with `kind` `deposit` or `withdrawal`: now
  `409` `not_editable` on every service. A manual portfolio's money in and out are the movements of its
  account in Accounts (a giroconto into the account, or what a bank reads), as a manual service's
  already were; a synced service's are its provider's. The body keeps its shape, so the document only
  adds; the change of behaviour is the one exception to "additive" here.
- `GET /investments/{accountId}/operations/{eventId}`: `kind` no longer answers `deposit` or
  `withdrawal`; such an event is `409` `not_editable`.
- Added to `GET /investments/{accountId}/activity` (`source: "events"`): `movements`, on a manual
  portfolio only, the movements of its account in the period, newest first; `sums.deposits` and
  `sums.withdrawals` add them up there. A deposit or a withdrawal typed before stays stored and is no
  row of the Activity.

## Unreleased · The net worth, spending, pension fund and allocation reads on MCP (additive)

- Added seven MCP tools, read only, each answering its route of `/api/v1`. Scope `read`:
  `get_net_worth` (`GET /net-worth`, with `months`, `through`, `include_archived`),
  `get_net_worth_daily` (`GET /net-worth/daily`), `get_spending_breakdown`
  (`GET /transactions/spending/breakdown`), `get_spending_series` (`GET /transactions/spending/series`),
  `get_fund_valuations` (`GET /funds/{id}/valuations`) and `get_fund_contributions`
  (`GET /funds/{id}/contributions`). Scope `investments:read`: `get_investments_home`
  (`GET /investments/home`: totals and allocation by class, service and currency).

## Unreleased · The investment positions, activity and plan executions on MCP (additive)

- Added three MCP tools, scope `investments:read`, read only, each answering its route of `/api/v1`:
  `get_investment_positions` (`GET /investments/{accountId}/positions`: quantity, average cost,
  value, open and closed positions), `get_investment_activity` (`GET /investments/{accountId}/activity`,
  with `period`, `from`, `to`, `family`, `q`, `asset_id`, `page`) and `list_investment_plan_runs`
  (`GET /investments/{accountId}/plans/{planId}/runs`).

## Unreleased · The highest balance of each day (additive)

- Added to `GET /accounts/{id}/daily-balances`: `highs`, per day the highest balance of the day: the
  end of the day plus what left the account that day, the money in counted before the money out (the
  order inside a day is not known). The chart of an account at day grain draws it.

## Unreleased · An interest rule credits its manual account (additive)

- Added to `RULE_MODES` of `POST /interests` and `PUT /interests/{id}`: `credit_account`. The accrual
  pass writes each closed settlement of the rule once as an income movement on its account, on the
  settlement day; the settlement's `posting` becomes `posted`. A manual account only: any other is
  `invalid` with `reason` `not_manual`. `analyze_only` stays the default.

## Unreleased · A giroconto with a manual account writes its other leg (additive)

- Added to `POST /transactions/manual` and `PUT /transactions/manual/{id}`: the optional
  `transferAccountId`, another account of the person's. With it the movement is a giroconto with that
  account (`kind` still gives the sign, `categoryId` is ignored); without it, or `null`, the answer of
  before. Another person's account, or the movement's own, is `invalid_reference`.
- Changed: when the other account of a giroconto is a manual one — chosen with
  `PUT /transactions/{id}/transfer` (`kind: "account"`) or written as above — and no leg there pairs
  with it, the server writes the opposite leg on that account (same moment, opposite amount at the day's
  rate, no category) and pairs the two. The written leg follows its leg's amount and day and goes with
  it, until the person changes it. Nothing for an account a source reads, nor without the day's rate.

## Unreleased · «Try the reading again» says when the reading is refused (additive)

- Changed: `POST /connections/{id}/read` answers `204` only when the reading ran. A reading the server
  refuses is `409` with a `reason` of the closed list of a run (`busy` when a reading of the connection is
  already in progress, `not_active`, `pending`, `unavailable`, `auth`, `consent_expired`, `rate_limited`,
  `provider_down`, `invalid_data`, `failed`); before, it was `204` and nothing happened.

## Unreleased · The home's chart by chip, with the pension funds (additive)

- Added to `GET /investments/home`: the query `group` (`all`, `stocks_crypto`, `pension_funds`), the chip
  the chart draws. Without it, the answer of before.
- With `group`: `chart.funds`, one layer per pension fund with the shape of `chart.services` plus `fundId`
  (`accountId` is the fund's valuation account). A fund's gain between two readings is in the bar of the
  day the later reading describes (a reading of the 1st describes the day before); a bar with no reading
  is `null`, never zero. Its value holds each reading until the next one.
- With `group`: `chart.services` is empty for `pension_funds`; `chart.bars`, `cumulative` and `values` sum
  the chip's layers; the chart, `period.firstOn` and `period.span` start at the first data of the chip's
  groups; the Return view is on the scale of the chip's KPIs (`total` for `all`, the group's otherwise).

## Unreleased · No fee on a line with 0 shares, one bank movement per execution

- Changed: in `POST …/runs/{runId}/confirm` of a basket, a line with `quantity` 0 and a `fee` above 0 is
  `invalid` (it buys nothing, so it has no fee); a `fee` of 0 or none is accepted.
- The debit account (E7) no longer proposes one bank movement to two executions: a movement already
  proposed on another execution is not proposed again, and of two executions that match one movement the
  older (by due date) gets it. A skipped or expired execution gives its proposal back.

## Unreleased · A basket's line with no price, and its bank movement (additive)

- Changed: in `POST …/runs/{runId}/confirm` of a basket, `lines[].unitPrice` is optional on a line with
  `quantity` 0: a line with no price (`price_missing`) is confirmed with 0 shares, buys nothing, and its
  part goes to the next execution. A line with shares and no price is `invalid`.
- The debit account (E7) now proposes a bank movement for a basket's recorded execution: out of that
  account, for its purchases and their fees. `POST …/runs/{runId}/debit` links it to the purchase of the
  heaviest line (a movement documents one operation).

## Unreleased · Purchase plans of several instruments, whole shares (not additive)

The purchase plans of a manual portfolio are baskets (docs/design/investments-plans-whole-shares.md):
1-10 instruments by weight, an amount of each execution in the portfolio's currency (fees on top), whole
shares only, every execution a proposal to confirm; what an execution does not spend, and the whole
budget of one skipped or left open, goes to the next one. The plans of R5d are converted: their
instrument at 100 %, the amount to type again.

- Changed: `POST /investments/{accountId}/plans` takes `{ name, amount, instruments: [{ assetId | instrumentId,
  mic, weight }], frequency: day | week | month, interval, day, startOn, endOn, runsLimit, debitAccountId,
  fee }`; the weights are percentages that make 100, the start is today or later. The body of R5d
  (`instrumentId`, `quantity`, `fractions`, `mode`) is `invalid`.
- Added to `PATCH …/plans/{planId}`: `amount`, `instruments`, `frequency`, `interval`, `day` (a basket only).
- Added to each plan of `GET …/plans` and `list_investment_plans`: `model`, `instruments[]` (`assetId`,
  `name`, `instrumentId`, `mic`, `weight`), `carry`. For a basket `amount` is the amount of each execution
  (`null`: to type) and `currency` the portfolio's.
- Added to each run of `GET …/runs`: `budget`, `carryIn`, `carryOut`, `lines[]` (`assetId`, `name`,
  `weight`, `price`, `priceCurrency`, `priceOn`, `fxRate`, `target`, `quantity`, `spent`, `state`:
  `buy` | `too_expensive` | `price_missing` | `skipped`, `eventId`); the state `expired`; the reasons `market_closed`
  and `amount_missing`; the frequency `day`.
- Added: `POST …/runs/{runId}/preview` `{ lines: [{ assetId, unitPrice?, quantity? }] }`: the proposal with
  the corrections, nothing written.
- Changed: `POST …/runs/{runId}/confirm` takes `lines: [{ assetId, quantity, unitPrice, fee? }]` for a basket
  (every line, each once; all purchases or none) and answers `{ id, ids }`. A quantity of preview and
  confirm with a fraction of a share is `invalid`. The plan's fixed fee is in the portfolio's currency,
  converted at the ECB rate of the day for an instrument in another currency; the `fee` of a line is in
  the instrument's. A line the job proposed to buy, confirmed with 0 shares, is `skipped`.
- `POST …/runs/{runId}/skip` on a basket's execution still `pending` or `waiting_price` while the proposal
  before it is open: 409 `not_editable` (the proposal stays to confirm or skip first).
- `POST …/plans/{planId}/backfill` on a basket: `invalid` (`plan_model_retired`).
- Added: the event `plan_amount_missing` of «Da fare» (a converted plan with no amount yet).

## Unreleased · Payroll by year: gross earned and theoretical gross (not additive)

`GET /payroll/payslips` and `get_payroll` give the KPIs of each year, not of the whole register.

- Removed: the top-level `kpis` (`net3`, `net6`, `net12`, `taxRate`, `ral`).
- Added to each `years[]`: `kpis` with `net3` (the mean net of the year's last three ordinary payslips),
  `taxRate` (taxes over gross across the year's ordinary payslips) and `theoretical`: the «Retribuzione di
  fatto» of the year's latest ordinary payslip (`from`) × `months` (12 and the employer's extra payments),
  its gross when the payslip has no such field (`basis` `gross`, else `contractual`); `null` when the year has
  no ordinary payslip. The gross earned in the year is `totals.gross`, the mean monthly net `averages.netPay`.

## Unreleased · Categories learnt from every correction, the top three and the group (additive)

- New: `GET /transactions/{id}/category-suggestions`: `categoryId` (the cascade's answer, or `null`)
  and `top`, the three likeliest categories of the movement's kind, for the top of the category
  selector. A giroconto is `not_found`.
- Added to `POST /transactions/manual/suggestion`: `top`, as above.
- A suggestion may be a group (a category with no parent), with the reason code `group`, when no
  sub-category is likely enough.
- Every confirmation or correction — `POST /transactions/categories/confirm`, `.../choose`,
  `PUT /transactions/category` — trains the model again in the worker, not only the memory.
- No route reads another app's export: the release imports it once with the worker's command
  `node /app/worker.mjs --import-labels <file|-> --user <id>` (labels in `category_labels`; a row
  that is the only match of one movement here gives it the export's category, never over a person's
  choice and never to a giroconto).

## Unreleased · Giroconti without a category, the default tree of 11 groups (not additive)

A giroconto between two accounts has no category any more (it replaced QC7, "Transfers with flat
categories"): it has the other account, one of the person's or one outside Ledgerly.

- Removed: the value `transfer` of a category's `type` and of a macro, in `GET`/`POST /categories`,
  `PATCH /categories/{id}`, `GET`/`POST /categories/{id}/macro-move`, `GET /categories/board`,
  `PUT /source-categories/{id}` and the `macros` of a movement (`GET /transactions/{id}`,
  `GET /transactions/view`). `macros` is empty on a giroconto. A movement of type `transfer` is never
  given a category: `PUT /transactions/category` leaves it alone.
- Added to a movement (`GET /transactions/{id}`, `GET /transactions/view`): `transferOutside` (the other
  side is outside Ledgerly) and `transferAccountId` (the partner's account, or the one chosen while the
  partner has not arrived). The badge `unpaired` now means "choose the account": no partner, no account,
  not outside. `unpairedTransferCount` counts the same.
- New: `PUT /transactions/{id}/transfer` (`account`, `outside` or `none`),
  `POST /transactions/transfer-pairs` (a pair by hand), `GET /transactions/transfer-proposals` and
  `POST /transactions/transfer-proposals/{id}` (`accept` true or false).
- `POST /categories/defaults` creates each chosen group with all its sub-categories: the
  keys are the 11 groups of `groups.json` (`food_drinks`, `shopping`, `housing`, `transportation`,
  `vehicle`, `life_entertainment`, `communication_pc`, `financial_expenses`, `investments`, `income`,
  `others`); `count` is the categories created.

## Unreleased · The plugins' application and state: the web's session only (not additive)

`PATCH /plugins/{pluginId}`, `PUT /plugins/{pluginId}/credentials` and
`DELETE /plugins/{pluginId}/credentials` have the scope `session`, as the keys of a broker and the IBAN:
a Client API token, `write` included, gets `403`. A token that could replace the credentials of a
plugin's application could send the next bank authorisation to an application of somebody else. No MCP
tool reached them. The web's pages use the session and change nothing.

## Unreleased · R5f.2 · The clean-up: the deprecated keys are removed (not additive)

`GET /meta` answers `apiLevel` 2 and `minClientLevel` 2. Removed:

- Payroll: `type` of the rows of `GET /payroll/payslips` and of `get_payroll`; `type` of the payslip of
  `GET /payroll/payslips/{id}` and of `get_payslip`; `type` of a manual payslip
  (`/payroll/manual-payslips`). Read `kind` and `extraNumber`. An employer may now have up to 12 extra
  payments (`extraMonths`, `extraNumber` 1-12).
- Funds: `payslipType` of the rows of `payslips` of `GET /funds/{id}/contributions`. Read `kind` and
  `extraNumber`.
- Time off, `GET /timeoff/{year}` and `get_time_off`: `allowance`, `vacation`, `rol`, `residualInputs`,
  `forecastInputs`, `accrual`, `totalAllowanceMinutes`, `allowanceMismatch`, `unrecorded`, `overdrawn`,
  `totals.byKind`, `months[].payroll`, `months[].recorded`, and `kind` of the rows and of the days of
  `balances[].residualInput`/`forecastInput`. Read `types`, `allowances`, `balances`, `unrecordedByType`,
  `overdrawnByType`, `totals.byType`, `months[].payrollByType`/`recordedByType` and `typeId`.
- Time off, the routes `GET /timeoff/allowances` and `PUT /timeoff/allowances/{year}` and the MCP tools
  `list_time_off_allowances` and `save_time_off_allowance`. Use `PUT /timeoff/types/{id}/allowances/{year}`.
- Time off, `POST /timeoff/leave` and `POST /timeoff/leave/undo`: `kind`, `editedKind`, `otherKind` and
  `rows[].kind`. `typeId` is required (`rows[].typeId` too).
- Interests: `dayBasis` of `GET /interests`, `GET /interests/{id}`, `list_interest_rules` and of the
  bodies of `POST /interests` and `PUT /interests/{id}`. Read and send `dayCount`.
- Preferences: `patronSaint` of `GET`/`PATCH /preferences`. The days off of the year are
  `GET /timeoff/rest-days`.
- Investments: `funds` of `GET /investments/home` (the pension funds are in `groups`); the value
  `planned` of `providers[].status` of `GET /investments/catalog`.
- Imports: the kinds `cometa_operations` and `cometa_position` of `POST /imports` (`400` `invalid` now,
  `415` before).

## Unreleased · R5f.1 · Before the clean-up of the schema

- `GET`/`PUT /settings/profile`: `patronSaint` is deprecated, removed in R5f. The days off of the year are
  Time off's rest days (`GET /timeoff/rest-days`).
- `dayBasis` of an interest rule is worked out from `dayCount` (`360`, else `365`): the same values as
  before.
- Nothing else changes on the wire: the keys deprecated by R5g leave in R5f.2.

## Unreleased · The plugins' new section, its server part (H56)

- `GET /plugins`: `pluginState`, the state of the plugin for the person (`not_active`, `not_connected`,
  `connected`, `disconnected`, `needs_cleanup`); `health`, the worst of its connections' (`action_needed`,
  `error`, `late`, `reading`, `on_demand`, `up_to_date`; null without a connection of a plugin on);
  `deactivatedAt`; `leftovers {accounts, categories, pendingTx, pendingDays}`, what still depends on the
  plugin; `capabilities {reads, writes}`. `state` and `pausedSince` stay as they were.
- `GET /sources/{slug}/deactivation`: also for a plugin that is off with data here (`needs_cleanup`);
  `movements` (on the accounts converted) and `credentials` (whether credentials are saved).
- `POST /sources/{slug}/deactivate`: also for a plugin that is off with data here, the way out of
  `needs_cleanup`. Optional body `{force, stopReading}`. The `409` names its cause in `reason`:
  `not_active` (off, nothing to convert), `reading_in_progress` with `startedAt` (a reading older than
  15 minutes stops with `stopReading: true`), `plugin_down` (the plugin does not answer: `force: true`
  turns it off all the same). `not_turned_off` stays for anything else.
- Error body: `startedAt`, for `reading_in_progress`.
- `PATCH /plugins/{pluginId}`: `404` is the instance without such a plugin, the client's `not_available`.
- `POST /connections`: a plugin the person has not turned on is `409` `not_active`. «Connect» no longer
  turns a plugin on: «Activate» (`PATCH /plugins/{pluginId}`) comes first.
- `GET /connections`: `status.text` adds `failed` (the last reading failed and no schedule tries again:
  `value` `late`, `action` `update`; before, `pausedSchedule`). A connection of a plugin turned off stays
  `pausedProvider`: its plugin is `needs_cleanup` in `GET /plugins`.
- `GET /connections`: a connection of a plugin read by the core (a source, a calendar) whose plugin is off is
  `providerActive: false`, `status` `pausedProvider`, and offers no capability, as a bank's already did.
- `GET /accounts`, `GET /accounts/{id}`: `sourceState` (`live`, `stopped`, `former`; null for an account
  that never had a source), `formerSource` and `stoppedSince` (since when a `stopped` account is not read;
  until when a `former` one came from its source).
- `GET /net-worth`: each row of `accounts` adds the same `sourceState`, `formerSource` and `stoppedSince`.

## Unreleased · What a plugin reads (PERS-601)

- `GET /plugins`: `kinds`, what each plugin reads, from its manifest's capabilities: the kinds of the runs
  of its pass, in their order (`accounts`, `transactions` for a bank or a source; `leave` for a calendar of
  days off), the same words as the `kind` of `GET /connections/runs`.

## Unreleased · Funds: a payslip's kind in the Contributions tab (R5g follow-up)

- `GET /funds/{id}/contributions`: a row of `payslips` adds `kind` (`ordinary`, `extra`, `bonus`,
  `settlement`) and `extraNumber` (`extra` only: 1 is a 13th). Deprecated, removed in R5f: `payslipType`.

## Unreleased · Payroll: the refusals of a manual payslip (R5g follow-up)

- `POST`/`PUT /payroll/manual-payslips`: a month — or an extra payment — of the year that already has an
  applied payslip is `409` `conflict` with reason `month_applied`. Reason `conflict` stays for a document that
  already has a payslip and for a write at the same time (send it again).
- A refused manual payslip leaves its `documentId` as it was: in the inbox, `needs_review`. Send the payslip
  again, or delete the document with `DELETE /payroll/payslips/{id}`.

## Unreleased · R5g step 2 · Payroll: manual payslips, the employer, the fields as pairs

- `POST /payroll/manual-payslips` (`201`), `GET`/`PUT`/`DELETE /payroll/manual-payslips/{id}`: a payslip typed by
  hand — `kind` (`ordinary`, `extra`, `bonus`, `settlement`), `year`, `month` (required for `ordinary`, none for
  `extra`), `extraNumber` (`extra` only, 1-3), `paidOn`, `gross`, `taxes`, `contributions`, `net` (at most
  `gross`), optional `fields` (pairs of the catalogue) and `documentId` (a payslip's document, read and not
  applied: upload it with `POST /imports` first). It is applied at once. `409` `conflict` for a month already
  applied; `DELETE` answers `deletedDocument`.
- `GET`/`PUT /payroll/employer`: `payFrequency` (`monthly`, `semimonthly`, `biweekly`, `weekly`) and
  `extraMonths` (the month of each extra payment, at most 3); `configured` false is the default (monthly, one
  extra payment in December). The yearly gross (`kpis.ral`) expects every extra payment listed.
- `GET /payroll/fields`: the catalogue of the person's payslips, the base fields then their country's
  (`key`, `group`, `base`, `summed`).
- `GET /payroll/payslips` (and `get_payroll`): a row adds `kind`, `extraNumber`, `source` (`read`, `manual`),
  `documentId` and `fields` (the country's fields as pairs). A manual row without a document has its own id as
  `id`, `state` `applied`, an empty `fileName`. `GET /payroll/payslips/{id}` (and `get_payslip`): `payslip` adds
  `kind`, `extraNumber`, `source` and `fields`.
- `DELETE /payroll/payslips/{id}` of a manual payslip's document deletes the payslip with it;
  `POST /payroll/payslips/{id}/reopen` of one is `409` `invalid_state`; applying a read payslip over a month
  typed by hand is `409` `conflict`.
- Deprecated, removed in R5f: `type` of the register's rows and of a payslip (read `kind` and `extraNumber`).

## Unreleased · R5g step 2 · Interests: the conventions of a rule are fields

- `GET /interests`, `GET /interests/{id}` (and `list_interest_rules`): a rule adds `dayCount` (`365`, `360`,
  `act_act`: the actual days of each day's year), `periodAnchor` (`calendar`, the only one) and
  `paymentWindowDays` (days after the settlement date the bank's payment is looked for; `null`: 10, or 1 for
  a daily payout, as before).
- `POST /interests`, `PUT /interests/{id}`: the same three fields, optional. Without `dayCount` the rule takes
  `dayBasis`, or `365`; `dayBasis` is optional now.
- Deprecated, removed in R5f: `dayBasis` (read: `dayCount`, `365` for `act_act`).

## Unreleased · Time off: the types of leave are the person's (R5g, step 1)

- `GET /timeoff/types` (MCP read), `POST /timeoff/types`, `PUT /timeoff/types/{id}`, `DELETE /timeoff/types/{id}`
  (`409` `conflict` with reason `in_use` when the type has days; `conflict` with reason `conflict` for a name
  already used): a type has a `name`, a `color` (a token of the design system), a `unit` (`day`, `half_day`,
  `hours`), `hasAllowance` and `toCalendar`. The first time, a person of a country with a pack gets its types
  (`IT`: Ferie, ROL e permessi); a person who had time off before gets the four types of the old kinds.
- `PUT /timeoff/types/{id}/allowances/{year}`: `days` and `carriedDays` (a payslip's own carry-over wins).
- `GET`/`PUT /timeoff/settings`: `workDays` (0 Sunday … 6 Saturday) and `yearStartMonth`.
- `GET`/`POST /timeoff/rest-days`, `DELETE /timeoff/rest-days/{id}`: the days of the year the person does not
  work (the patron saint), added to the holidays.
- `GET /timeoff/{year}` adds `types`, `allowances`, `balances` (one per type with an allowance: residual,
  forecast, accrual and their inputs), `workDays`, `yearStartMonth`, `window`, `hasHolidayCalendar`,
  `unrecordedByType`, `overdrawnByType`, `totals.byType`, `months[].payrollByType`/`recordedByType`, and
  `typeId`/`minutes` on rows and days. Without a holiday calendar no holiday is computed any more (ST-20).
  In a year with no applied payslip a day before today is `taken`.
- `POST /timeoff/leave` and `POST /timeoff/leave/undo` take `typeId` (and `editedTypeId`, `otherTypeId`,
  `minutes` for a type in hours).
- Deprecated, removed in R5f: `vacation`, `rol`, `residualInputs`, `forecastInputs`, `accrual`, `allowance`,
  `totalAllowanceMinutes`, `allowanceMismatch`, `unrecorded`, `overdrawn`, `totals.byKind`,
  `months[].payroll`/`recorded`, the `kind` of rows and days (worked out from the types: the old kind, or
  `other` for a type made since), the `kind` fields of the leave requests, and `GET`/`PUT /timeoff/allowances`.
## Unreleased · CSV import and a source's refusals for the client (client 23)

- `POST /accounts/{id}/csv/preview`: an optional `map` field (the map as JSON, the body of
  `PUT /accounts/{id}/csv-map`): the rows follow the columns the person chose, before the saved map
  and the proposed one. A `map` that is not a map is `400` `invalid`. Without it, nothing changes.
- `GET /sources/{slug}`: `refused` (`count`, `accountIds`), the movements among `unsent` that the source
  refused (`sendState` `not_sent`), and the accounts they are on.
- The CSV routes are in the entry `@ledgerly/api-contract/transactions` (`csv`).

## Unreleased · Investments: the purchase plans of a manual portfolio (R5d, step 2)

- `GET /investments/{accountId}/plans` (MCP `list_investment_plans`, read only), `POST` the same path,
  `PATCH /investments/{accountId}/plans/{planId}`: a plan buys one instrument for an amount or a quantity
  (fractions or whole units), every N weeks, months or quarters on a day, from a start to an end or a number
  of instalments; an optional debit account (only to find the bank movement: a plan never writes a
  deposit), a fee per instalment (an amount, or a percentage as the funds': `"0.19"` is 0,19 %), the mode
  `propose` (default) or `auto`, the state `active`, `paused`, `ended`. Only on a manual portfolio. `currency`:
  the asset's, the currency of the amount, the fee, the price and the proposal; the debit has its own.
- `GET …/plans/{planId}/runs`, `POST …/runs/{runId}/confirm` (with corrections), `POST …/runs/{runId}/skip`,
  `POST …/runs/{runId}/debit` (links the movement the matcher proposed),
  `GET …/plans/{planId}/backfill` (the past due dates to record, at most 60, oldest first, each with its
  close and proposal when the registry has one; `more` when others follow), `POST …/plans/{planId}/backfill`
  (at most 60 past due dates, all or none).
- A manual portfolio's purchase or deposit dated before the portfolio was made moves its start back to that
  day (P4); `400` `before_positions` when its days before were a value only («Switch to positions», or an
  account that had a balance). The plans are in the entry `@ledgerly/api-contract/investments` (`plans`).
- Activity rows: `plan` (`planId`, `runId`, `name`, `automatic`), null for any other operation.
- «Da fare» and the notifications: the events `plan_run_to_confirm`, `plan_run_no_cash` (an `auto` instalment
  the portfolio's cash could not pay: record a deposit, then confirm) and `plan_run_price_missing`, on the page
  `investment_plan` (target: the plan's portfolio), with `params.date`, the due date. No amount, no name.

## Unreleased · Import a CSV file of movements (R5c, P5, decision ST-8)

Four new routes, for an account «a mano» only (no source): an account with a source answers `409`
`conflict` with reason `account_not_manual`, an archived one `account_unavailable`, another person's
`404`. A file is at most 5 MiB and 20,000 rows (`413` `too_large`, reason `too_many_rows` for the
rows); an empty one is `400` `invalid` with reason `empty`.

- `POST /accounts/{id}/csv/preview` (scope `read`, `multipart/form-data`: `file`): writes nothing.
  The delimiter found, the header's names, the number of rows, the map saved for the account
  (`savedMap`) and the one the file proposes (`proposedMap`), and the first 20 rows read with the
  saved map, or the proposed one: `row` (from 1, as a spreadsheet numbers it), `outcome` `ok` or
  `refused`, `reason`, `on`, `amount`, `payee`.
- `POST /accounts/{id}/csv/import` (scope `write`, `multipart/form-data`: `file`, `map` as JSON,
  `saveMap` `true` to keep the map): each row becomes a manual movement and changes the balance as a
  movement written by hand. Answers `created`, `duplicates` (rows already imported: the same file
  sent twice writes once) and `refused` (`row`, `reason`: an open code such as `bad_date`,
  `bad_amount`, `no_amount`, `zero_amount`, `future_date`, `missing_column`).
- `GET /accounts/{id}/csv-map` and `PUT /accounts/{id}/csv-map` (scopes `read` and `write`): the map
  of the columns saved for the account (`{ "map": … }`, null when none). A column is its place in the
  row, from 0; the amount is one signed column or a debit and/or a credit column.
- No MCP tool: the routes write, or read a file.

## Unreleased · The plugins say what reads them (R5c, P3b)

- `GET /plugins`: every plugin has `kind` — `bank` (a bank's plugin), `source` (a source read with
  the person's own credential) or `calendar` (a calendar of days off) — and `fields`, the fields of
  the credential of a connection as its manifest describes them, in the person's language (name,
  type, required, label, help): never a value. A source or a calendar is listed like any plugin of the
  instance, from its manifest.
- `POST /connections`: the credential is checked against the plugin's `fields` (a required field
  empty: `invalid` with reason `empty`; a secret that no HTTP header can carry: `invalid` with reason
  `rejected`); a field the manifest does not name is dropped. The plugin checks the rest (a Trek
  address that is not `https://`, for one) at «Test the connection».

## Unreleased · Wallet and Trek are plugins (R5c)

- Every answer that names a provider (`GET /connections`, `GET /accounts`, `GET /source-categories`,
  the runs, …): the connections and accounts of Wallet and Trek have the provider `plugin:wallet` and
  `plugin:trek`, no longer `wallet` and `trek`. The source's page keeps its slug (`wallet`, `trek`).
  `POST /connections` takes `plugin:wallet` and `plugin:trek`, and turns the plugin on for the person.
- `GET /timeoff/…`: unchanged, a day of the calendar was already `external`.

## Unreleased · Interests: no rule publishes on its source (R5c, decision H37)

- `POST /interests` and `PUT /interests/{id}`: `mode: "post_to_provider"` answers `422` with the new error code `mode_retired`. The mode stays in
  the schema and in the answers; the release turns every rule that had it to `analyze_only`.
- `POST /interests/{id}/settlements/{entryId}/posting` publishes nothing: it answers the posting state
  the settlement has. `PUT …/posted` is unchanged.

## Unreleased · Time off: a calendar that may only read (R5c)

- `GET /connections` (and every answer that carries a connection's `status`): `status.text` can be
  `readOnly`, with `value: "action"` and `action: "replaceKey"`: the external calendar of time off
  takes no writes with the saved key, and the days written in Ledgerly stay to be sent. The
  connection's `errorCode` is then `read_only`.

## Unreleased · Investments: what the client asked of the manual portfolio (PERS-591)

- `POST /investments` with `kind: "portfolio"`: `url: ""` is no address (it answered 500), a bare host is
  `https://`, as for a manual service.
- `@ledgerly/api-contract/investments` exports `instruments` (the search of the registry).
- `GET /investments/{accountId}`: `service.portfolio`, true for a manual portfolio.
- `GET /investments/home` (and `include=funds`): each row has `valueOnly`, true for a `manual_portfolio` kept
  by its value alone («Value only»), false for a manual portfolio with positions and cash and for every other
  kind. `kind` does not change.
- `POST /investments/{accountId}/operations` takes `kind: "fee"` on a manual portfolio (`on`, `amount`,
  `note`): a fee of its own, paid from the cash, refused with `negative_cash` as a purchase. On another
  service: `not_editable`.

## Unreleased · Investments: the manual portfolio (R5d, step 1)

- `GET /instruments/search?q=` (scope `investments:read`, no MCP tool): instruments by ISIN, name or
  ticker, at most 20, each with its markets (`mic`, `ticker`, `currency`, `priced`); `complete` is
  false when OpenFIGI or ESMA FIRDS do not answer.
- `POST /investments` takes `kind: "portfolio"`, on an existing account (`accountId`) or a new one
  (`name`, `currency`). `not_eligible` has the reason `synced` for an account a source reads; the
  catalog's `existing` rows may say it too.
- `POST /investments/{accountId}/operations` takes `kind: "buy"` on a manual portfolio:
  `instrumentId`, `mic`, `on`, `quantity`, `unitPrice` or `amount`, `fee`, `fxRate`, `note`. A sale
  of more than the quantity held: `409` with the reason `quantity_exceeded`.
- `PUT /investments/{accountId}/holdings/{holdingId}/price-mode` `{ mode: "auto" | "manual" }`.
- A manual portfolio keeps cash (D2): `deposit` and `withdrawal` on `POST /investments/{accountId}/operations`
  take `on`, `amount`, `transactionId` and `note`; on another service they stay `not_editable`.
  A purchase, a fee or a withdrawal that leaves the cash below zero at the end of a day — or a change
  or a deletion that leaves a later day so — answers `409` with the reason `negative_cash`.
  `GET /investments/{accountId}/holdings` (and `get_investment_holdings`) answer `cash`, null for
  another service.
- `POST /investments/{accountId}/conversion` («Switch to positions», D4): `on`, `positions`
  (`instrumentId`, `mic`, `quantity`, `unitPrice`, `fxRate`) and `note`. The value of that day stays:
  the cash is the value less the positions; positions worth more answer `409` `negative_cash`.
- Every asset (`GET /investments/{accountId}/holdings`, MCP `get_investment_holdings`, the assets of
  the pages) has `instrumentId`, `mic` and `price` (`mode`, `on`, `source`, `stale`).
## Unreleased · Funds: one read for a fund's page, the gain of an archived fund (R5b)

- `GET /accounts/{id}` (and the answers of `POST /accounts` and `PATCH /accounts/{id}`): `fundId`, the
  pension fund whose value the account holds; null for any other account.
- `GET /investments/funds` and MCP `list_funds`: an archived fund has the paid-in money and the gain
  since it started that its page shows (before: null). Its value stays null.
- `GET /todo` and `GET /notifications`: the target of a fund (`page: "fund"`) has `pageId`, the account
  that holds its value: the fund's page is `/investments/{pageId}`. Left out for the other targets.
- `GET /search`: every record has `accountId`, the account of a fund; null for a pocket or a
  subscription.

## Unreleased · Addons: the pension funds are part of Investments (R5b)

- `GET /addons` no longer lists `funds`, and `PUT /addons/funds` answers `invalid`: the pension funds
  follow the addon `investments` (routes, MCP tools, the job of the debits, the alert «fund to
  verify», the search). Payroll's `stops` name `investments` for `payroll_contributions`.
- A person who had `funds` off and `investments` on now sees the funds; nobody has that today.

## Unreleased · Investments: one list with the pension funds (R5b)

- `GET /investments/home`: `total` and `groups`. One total of the services, the manual portfolios and
  the pension funds, equal to `buckets.investments` of `GET /net-worth`; `groups` are `stocks_crypto`
  and `pension_funds` (a group with no row is not listed), each with its `kpis` and its `rows`. The
  four KPIs, for the total and for each group: `value` today, `paidIn` and `gain` of the period, `rate`
  (Modified Dietz; for both groups Σ gain over Σ average capital, with `rateReason`). A row has `kind`
  (`service`, `manual_portfolio`, `pension_fund`), `accountId`, `fundId`, `name`, `currency`, `value`,
  `displayValue` and `inTotal`. `funds` stays until R5f.
- `GET /investments` and MCP `list_investments`: `kind` on each service (`service` or
  `manual_portfolio`). With `include=funds` (MCP argument `include`) the answer adds `total` and
  `groups` as the home has them; without it the answer is the one of before.
- `GET /investments/funds` (scope `read`, MCP tool `list_funds`, read only): every pension fund, open
  and archived, with its account, its value today in its currency and in the display currency, its
  last valuation, the money paid in and the gain since it started, and its state. No type.
- `GET /net-worth`: `investmentGroups`, `buckets.investments` split into the two groups of Investments,
  and `investmentGroup` on each account (null outside the bucket).
- No value `pac` in any answer.

## Unreleased · Alerts: «Da fare», the apps' check, the channels of each event (R5e)

- `GET /todo` (scope `read`, MCP tool `list_todo`): the open facts that ask for an action, oldest first,
  read fresh at each call (movements to categorise, payslips to review, transfers to confirm, a fund to
  verify, a connection to repair or renew), one item per fact: `event`, `addon`, `params` (counts, whole percents, days, dates: never an amount,
  a bank, an account or a name), `target` (`page` and `id` to open), `since`.
- `GET /notifications?since=&limit=` (scope `read`): the read of the apps' periodic check. Only events
  with the device channel on; `category` is `action`, `reminder` or `report`; `cursor` for the next call.
- `POST /notifications/{id}/read` (scope `write`, `204`): the device does not show it again. `404` when
  it is not yours.
- `GET /notification-preferences` (scope `read`) and `PUT /notification-preferences/{event}` (scope
  `write`, `{inApp?, email?, device?}`): the channels of each event. `locked` lists what cannot be
  changed: `inApp` of an event that asks for an action, `email` of an event without one (the four
  states of «Da fare»); `invalid` for a change of either, `module_inactive` for an event of an addon
  that is off. The email of `monthly_summary` is the preference `monthlySummary`.
- An event of an addon that is off is in none of these answers.
- `GET` and `PATCH /preferences`: `hideAmounts` («Nascondi importi»), one switch for every client of
  the person; off for everybody until they turn it on.

## Unreleased · Subscriptions every N weeks or months, the optional vote, the day of a pocket (R5a)

- `POST` and `PUT /subscriptions`: `every` `{unit: "week" | "month", count}` (1 to 12 weeks, 1 to 24 months)
  sets the frequency; `cycle` stays and is ignored when `every` is given. A change that leaves `every`
  out keeps the one saved while `cycle` is the same. `noVote: true` saves no vote.
- `GET /subscriptions`: `cycle` is `custom` when the frequency is none of the 4 cycles, and then the row
  has `every`; `noVote: true` when there is no vote (`utility` is then 5). With `?account=<id>` the two
  lists hold only what that account pays; the totals stay those of every subscription.
- `POST` and `PUT /pockets`: `accrualDay`, 1 to 31, the day of the month the accrual lands on (the last
  day of a shorter month); left out on a change, the pocket keeps its day. A pocket's row has
  `accrualDay` when it is not the 1st.

## Unreleased · the first start and the defaults of the instance (R5a)

- `GET /countries` (scope `read`): the countries with a pack of rules and what each proposes (currency,
  zone, number format, language, first day of the week, tax on interest). Any other country proposes nothing.
- `GET /onboarding` (scope `read`): `{pending, country, proposal}`, whether the first start is ahead of
  the person, their country, and the instance's defaults (null before an admin chose them).
- `POST /onboarding` (scope `write`): country, format and addons; it ends the first start. The first
  admin's choice becomes the instance's defaults.
- `PUT /country` (scope `write`): the person's country; the format stays.
- `GET` and `PUT /server/defaults` (scope `admin`): the instance's defaults, which a person signed up
  later starts from.
- `GET /api/web/session` (the web's own): `onboarding`, true while the first start is ahead of the person.

## Unreleased · Addons: the modules a person turns off (R5a)

- `GET /addons` (scope `read`): every addon (`investments`, `funds`,
  `payroll`, `timeoff`, `budgets`, `subscriptions`, `pockets`, `interests`) with `group` (`work` for
  Payroll and Time Off), `active`, and `stops`, what another addon loses while this one is off.
- `PUT /addons/{id}` (scope `write`) `{active}`: turns one addon on or off and answers as `GET /addons`.
  The data of the addon stays; net worth and totals do not change.
- Error code `module_inactive` (`409`, `reason` = the addon): every route and read tool of an addon the
  person has off answers it; an MCP tool says `module_inactive: <addon>`. The OpenAPI document names the addon of a route in `x-addon`. A person of
  today has every addon on, so nothing answers it until a switch is turned.
- `GET /search` leaves out the kinds of an addon that is off.
- `GET /api/web/session` (the web's own): `addons`, the addons that are on.

## Unreleased · payroll: a signed address of a payslip's original (R4)

- `GET /payroll/payslips/{id}/original-link` (scope `read`): `{url, expiresAt}`, the address of the
  payslip's original PDF for five minutes. `404` when the payslip is not yours or its original is gone.
- `GET /api/v1/originals/{token}`: the original itself, inline, without a session or a token (the
  address is the credential). `403` with `reason` `link_invalid` (altered) or `link_expired`, `403`
  in a browser signed in as another person or for a person blocked since, `404` when the original is gone.

## Unreleased · R3-coda: merge proposals, the web's server reads, the last writes of the web

- `POST /api-clients` (scope `security`, the web's session only): makes a Client API and answers its
  secret once; `400 invalid` for a name or a scope the rule refuses.
- `POST /banks/access` and `POST /connections/{id}/renew`: the bank's page to open, bound to the session
  of the call; a call with a token answers `409 no_session`.
- The connections of the core are served by the generic routes, by the provider's id: `POST /connections`
  (`invalid` with `reason` `empty`, `rejected` or `provider`), `DELETE /connections/{id}` (a source of days
  drops its removals still waiting), `POST /connections/{id}/test` and `/history`, `GET` and `PUT
  /connections/{id}/accounts` (`reason` is the card's code). `capabilities` says so. The reason
  `core_provider` is gone.
- The web's session counts its calls in two windows of 1200 a minute: the browser's (`Sec-Fetch-Site`
  sent) and the web's server's (not sent). A client in a loop is still answered `429` in either.
- `GET /timeoff/{year}`: `external`, the external calendar's own figures of the year in days (`used`,
  `remaining`, `totalAvailable`) as its last pass said them; null without a calendar or a pass of that year.
- `GET /connections`: each connection has `historyDepth`, the months of movements its cursor reads
  today (null for a provider without a chosen depth); `shared`, the accounts a bank's access shares,
  also for a plugin paused (null for a connection that is not a plugin's); `service`, the `accountId`
  of an investment service with a key, whose page has its settings (null otherwise).
- `GET /connections?runs=N`: the last N runs of each connection, 1 to 40; 10 without it.
- `GET /connections`: each connection has `consecutiveFailures`, the failed readings in a row since the
  last good one (0 after a good one).
- `GET /plugins`: each plugin has `countries`, the ISO codes of its manifest's `country` connection field
  in the manifest's order; empty for a plugin without that field.
- `GET /categories/merge-proposals`: the pairs of categories that look like the same one, each side with
  `id`, `name`, `color`, `usage`, `hasChildren`, `canKeepOther`, and `sumsBudgets`.

## Unreleased · R3-coda: the reads of the sources, the catalog and the categories of a source

- `GET /connections/{id}/choice`: the step «Accounts» of a bank's connection: `bank`, `chosen`, the
  `accounts` still to choose (`providerAccountId`, `legend` with the number masked, `currency`,
  `defaultName`, `defaultType`, `ibanOwner`), the `linked` ones, the accounts here they can go to
  (`existing`) and the ones of another source that can move to the bank (`sameAs`). `?all=1` offers the
  accounts left out before too. `409 complete`: nothing is left to choose.
- `GET /connections/{id}/outcome`: the step «Done»: each account with its `movements`, `firstOn`,
  `balance` and `shared`, the `switches` of `?same=<bank account>.<account>,…`, the last `reading`
  (`failed`, `neverRead`, `retryAfter`, `accountErrors`), the `categories` of its movements (`read`,
  `categorised`, `suggested`, `open`, `waiting`, `any`), `reviewAccountIds` and `expiresAt`, counted by the
  server. `409 not_chosen`: the accounts are still to choose.
- `GET /plugins`: the plugins of the instance as the person has them: `state` (`active`, `paused`,
  `available`), `pausedSince`, `connections`, `credentials` (`saved`, `savedAt`, `invalid`, never the key)
  and `returnAddress`.
- `GET /sources/{slug}`: the page of a source: `deletedAccounts`, `unsent` (`count`, `accountIds`),
  `pendingDays`, and each connection's `shared` accounts and what «Disconnect» `leave`s.
- `GET /connections/runs`: the log of the readings of the last 30 days, newest first, of one connection
  (`?connectionId=`) or of all, `?limit=` up to 200, with `more`.
- `GET /investments/catalog`: `providers[].status`; the providers to come (`planned`) are listed too.
- `GET /source-categories`: `sourceName` and `source` (the slug of the source's page, or null) on each row.

## 2026-11-21 · investments: the Return view of each service (0.57.0)

- `chart.services[].returns` (`GET /investments/home` and the Overview of a service, which share the
  chart): each bar of the service on the scale of `chart.returns`, null where the bar is a gap or the
  period has no return to share. The layers of a bar add up to its `returns`.

## 2026-11-21 · funds: missing months and the last figures of the pages (0.56.0)

- Fix: `GET /funds/{id}/contributions` answered `500` for a fund with a month without its payslip:
  `payroll.periods[].missingMonths` is now what the domain holds, each month as its first day
  (`2031-05-01`), and the schema says so (it said `2031-05`, which no answer ever carried). This is the
  one change of a pattern; everything else is new.
- `period.span` (every read with a period): the days the period covers, `{from, to}`; «all» and a
  period that starts before the first data start at the first data.
- The measure (`summary` and `years[].summary` of `GET /funds`, `summary` of `GET /funds/{id}`):
  `valueToClosesPrevious` (`valueTo` is inside the period's dates but closes the period before) and
  `originShares` («Who paid in»: `[{key, amount, share}]`, the parts with money in the page's order,
  `you` without the voluntary payments, `share` of `paidIn`, 0 when nothing was paid).
- Every fund line (`funds[].line`, the Overview's `line`): `endClosesPrevious`, the same rule on `end`.
- `gain.bars[].stretches[].share`: the stretch's share of the period's return (null with no return).
- `GET /funds/{id}`: `accrualPeriod` (`month`|`quarter`, null without a payslip source).
- `GET /funds/{id}/contributions` and `/valuations`: `beforeFirst`.

## 2026-11-21 · investments: what the pages read (0.55.0)

The reads of Investments answer every figure the pages show, so a client never sums or scales. Every
field below is new; nothing that was there changes.

- Every P&L's parts (`pnl.parts` of the home, `local` and `display` of each service's P&L): `feesAndFx`
  (`fees` + `fx`, the tile «Fees and exchange») and `beforeFx` (`pnl` − `fx`, the bridge from the
  account's currency).
- `chart` (home and Overview): `returns` and `cumulativeReturns`, the Return view — each bar and the
  running total as a fraction of the period's capital, so the running total ends on the period's return
  (the portfolio's on the home, the service's display return on the Overview); all null when the period
  has no return to share.
- `GET /investments/{accountId}`: `service.manualPnl.staleDays`, the days after which a value typed by
  hand is old.
- `GET /investments/{accountId}/positions`: `startOn` (the day before the P&L's measured days start, for
  «positions on <date>»); `open.pnl` (the total row: Σ of the rows' `pnl`) and `open.cashShare` (the
  cash's share of `open.total`).
- `GET /investments/{accountId}/activity`: `sums.net` (deposits + withdrawals), `first` and `last` (the
  page's rows among `total`, 1-based, both 0 with none); for a manual service, `net`.
- `GET /investments/{accountId}/connection`: `sync.visibleCoverage` (`coverage` on the days the service
  reads: the windows that end after `managedSince`, by the person's day, those across it started there)
  and `sync.activityFrom` (the earliest day the flows cover, but quantities and balance history).
- MCP `get_investment` answers the same new fields, as it answers the route.

## 2026-11-21 · funds: what the pages read (0.54.0)

The reads of Funds answer every figure the pages show, so a client never sums, filters by period or
compares dates. Every field below is new; nothing that was there changes, but the order of
`GET /funds/{id}/settings` `fees`, which is now the page's (declared below).

- `origin` (in `summary`, `funds[].line`, `years[].summary`, the Overview's `summary` and `line`):
  `voluntary`, the part of `you` paid by hand, outside the payslip. Every fund line: `value`, the value
  the row and the total show (none for an archived fund in a period that reaches today).
- `gain` (home and Overview): `best` and `worst` (the index of the bar, null with none measured); each
  bar `stretches` (`{fundId, from, to, gain}`), `cumulative` (running total, null on a gap), `share` and
  `cumulativeShare` (the Return view: the bar's share of the period's return, a fraction, null with no
  return to share); each `funds[]` its `share`.
- `GET /funds`: `onTheWay` (open funds, as of today) and `awaitsPayslips`; `firstValueOn`,
  `firstPaidOn`; `accrued` (`{fundId, dueOn}` of the «Accrued» note, or null); `valuesSeen`; each fund
  `lastValueOn` (its newest value), `debit` (the active recurring debit: `sourceId`, `state`, `amount`,
  `frequency`, `day`, `status` found/awaited/missing/none with `on` or `by`, `accountId`, `accountName`,
  `payeeMatch`), `hasCalendar`, `onTheWay` (`{amount, periods: [{year, index, amount, due}]}`).
- `GET /funds/{id}`: `valueTodayOn`, `firstPaidOn`, `firstValueOn`, `units` and `lastPrice` (a fund with
  unit movements only), `bridge` (`{lines: [{key, amount, total}] | null, on}`, a fund with a payslip
  source only), `payslipsAccrued`, `debit`, `hasCalendar`, `onTheWay`, `recent` (the last five
  operations of the period that moved money, newest first, each with `gross` and `origin`),
  `operationsEver`, `competencesEver`, `valuesEver`; `forecast.layout` (`short`|`closed`) and
  `forecast.basis` (`plan`|`average`).
- `GET /funds/{id}/contributions`: `fund`; each operation `gross` (an exit negative) and `origin`
  (`payroll`|`rule`|`manual`|`import`); `totals` (the register's total row: `worker`, `employer`, `tfr`
  without the voluntary payments, `voluntary`, `other` with an exit's sign, `fees` as a cost, `net`);
  `operationsEver`, `fedBySources`; `payslips` (one per competence of the period: `competenceId`,
  `payslipId`, `documentId`, `month`, `payslipType`, `year`, `index`, `worker`, `employer`, `tfr`,
  `total`, `status`, `reason`) and `payslipTotals`; `payroll.toleranceDays`,
  `payroll.periods[].lastCreditedOn`; `debits` (every recurring debit, active or paused, `frequency`
  never null); `setup` (null for an archived fund: `defaultKind`, `defaultFees {voluntary, payroll}`,
  `periods` newest first, `pendingPeriod`).
- `GET /funds/{id}/valuations`: `valuesEver`, `lastValue {on, value}`, `lastValueClosesPrevious`,
  `notInValue`, `statements` (the positions a statement stated before N6, in the period); each line
  `valuationId` (the recorded value of that day, or null). `recorded` is newest first.
- `GET /funds/{id}/settings`: each source `nextDue` (the next due dates of a payslip source) and
  `dueDates` (the explicit due dates, typed); `payrollSourceId`; each fee `expired`, and `fees` in the
  page's order (in force first, by basis and by name, then the expired ones); `assetsEstimate`
  (`state` none/needs_value/estimated, `amount`, `rate` a fraction a year, `value`, `on`).
- `GET /funds/{id}/movement-candidates?accountId` (new, `read`): `{movements: [{id, on, payee, amount}]}`,
  the last 60 movements out of the account (any of the person's without `accountId`) since the fund
  started, newest first. A fund that is not the person's is `404`.
- `GET /funds/setup` (new, `read`): `{templates, taken}`, the fund templates as the form takes them and
  the payslip components another fund takes.
- MCP `get_funds` and `get_fund` answer the same new fields, as they answer the routes.

## 2026-11-21 · interests: one year to date (0.53.0)

- `GET /interests` (and `list_interest_rules`, the export): `rules[].accruedYtd` and `totals.accruedYtd`
  are now the figure of the rule's page — the settlements that start this year plus what is not
  settled yet — instead of the accruals since 1 January. `GET /interests/{id}` answers the same figure
  in `accruedYtd` and `rule.accruedYtd`. The two differed while days of last year waited for their
  settlement, for example on a rule paused across the new year. `grossYtd` (rules and totals) reads
  the same days, gross, so the net never exceeds it.

## 2026-11-21 · investments (0.53.0)

- `GET /investments` and the MCP tool `list_investments` (`investments:read`): `pnl.modifiedDietz`,
  the portfolio's Modified Dietz return of the period, and `pnl.services[].modifiedDietz`, each
  service's in the display currency (ratios rounded to 6 decimals, `null` when there is no capital
  to divide by). Every other field is as before; a period it cannot read is still the year running.
- The reads of the pages (new, `investments:read`), with `period` = `all`, a year or `custom` with
  `from` and `to` (none is the year running; a year to come is `400`): `GET /investments/home` (today's
  totals and allocation by class, service and currency, each service with its P&L of the period and
  its contribution, the parts, the charts, the pension funds), `GET /investments/{accountId}` (the
  Overview: the service, its P&L with `localReturn`/`displayReturn`, the chart with its markers, the
  contributions, the five latest events), `/activity` (`family`, `q`, `assetId`, `page`: fifty events
  a page, or a manual service's bank movements), `/positions` (open, closed in the period and ever,
  the contributions), and `GET /investments/catalog`. MCP tool `get_investment` (`account_id`,
  `period`, `from`, `to`; new, read only): the answer of `GET /investments/{accountId}`.
- `GET /investments/{accountId}/connection`, `POST /investments/connections` and `PUT
  /investments/{accountId}/key` (new, `session`): the Connection tab, a new connection and a new key.
  The web's own session only: a token gets `403`, and no MCP tool reads them.
- The writes of investments (new, `write`): `POST /investments` (201 `{accountId}`), `PATCH
  /investments/{accountId}`, `PUT /investments/{accountId}/value`; `POST
  /investments/{accountId}/operations` (201 `{id}`; a deposit, a withdrawal, an account valuation or a
  correction is `409` `not_editable`) and `DELETE .../operations/{eventId}`; `POST
  .../holdings/{holdingId}/reconciliation`; `POST .../readings/{readingId}/zero`; `POST
  .../transfers` (201 `{id}`) and `DELETE .../transfers/{eventId}`; `POST .../sync` (202), `POST
  .../key/check`, `DELETE .../connection`, `POST .../key/revoked`. An event, a reading or a holding of
  another service than the path's is `404`. Errors: `not_found`; `invalid` (`reason` `future_date`,
  `before_period`, `invalid_transaction`, `unknown_provider`, `invalid_credentials`,
  `unsupported_currency`); `conflict` with the other reasons of the domain (`not_eligible`,
  `not_read_only`, `cooldown`, `not_connected`, …).
- The web's own session gets the scope `investments:read`, so the Investments screens can read
  `/api/v1`. A token gets no new scope: it is still granted `read`, `write`, `imports` and
  `investments:read`, and an Investments route without `investments:read` is still `403`.

## 2026-11-21 · funds (0.52.0)

- `GET /funds` (new, `read`): the Funds home of a period (`period` = `all`, a year or `custom` with
  `from` and `to`; none is the year running; a year to come is `400`) — `period` with `firstOn`,
  `valueToday`, `summary` (the measure: `state`, `gain`, `market`, `fees`, `feesPartial`, `paidIn`,
  `origin` by you/employer/TFR/other, `rate` and `xirr` as fractions, `value` with `valueFrom`/`valueTo`,
  `notInValue`, `accrued`), `funds` (each with its `line`, `valueToday` and `stale`), `gain` (`grain`,
  `bars`), `values` (`{on, value, paid}`), `years` under «All». Amounts are decimal strings.
- `GET /funds/{id}` (new, `read`): a fund's Overview in the same period, with `beforeFirst`,
  `valueOlderThanOperations` and the `forecast` at the hypothesis rates. `GET /funds/{id}/valuations`,
  `/contributions` (the register, the periods of the payslip source, the accrued months, the recurring
  debit) and `/settings` (sources, fees with the rate as a percentage, payslip codes, taken
  components) (new, `read`): the other tabs.
- MCP tools `get_funds` (`period`, `from`, `to`) and `get_fund` (`id`, `period`, `from`, `to`) (new,
  read only): the answers of `GET /funds` and `GET /funds/{id}`.
- The writes of funds (new, `write`): `POST /funds` (201 `{id, published}`), `PATCH /funds/{id}`,
  `PUT /funds/{id}/state`; `POST`, `PATCH`, `DELETE /funds/{id}/valuations[/{valuationId}]`; the same
  for `/funds/{id}/operations`; `PUT` and `DELETE /funds/{id}/periods/{year}/{index}/{component}/decision`
  (the note only: the difference is the server's); `POST /funds/{id}/sources` and `PATCH
  /funds/{id}/sources/{sourceId}` (`{id, published}`), `PUT .../state`, `DELETE` (answers the source
  and its fees), `POST /funds/{id}/sources/restore`; `POST`, `PATCH`, `DELETE /funds/{id}/fees[/{feeId}]`;
  `POST /funds/{id}/competences/rebuild` (`{published}`). `GET /funds/{id}/debit-match`
  (`transactionId`, `accountId`; `read`): «Find this charge everywhere». Errors: `not_found`; `invalid`
  (`reason` `invalid`, `invalid_account`, `future_date`, `before_start`); `conflict` (`reason`
  `account_taken`, `duplicate_name`, `archived`, `linked`, `movement_taken`, `payroll_active`,
  `has_contributions`, `component_taken` with the other fund's name in `other`).
- The export's section `funds` reads the engine of the Funds pages (decision D8): `paidIn` and `gain`
  are those of «All», `value` today's.
- `POST /imports`: a `400` names the use case's refusal in `reason` (`empty`, `storage_failed`, …);
  the code stays `invalid`. The contract exports `MAX_FILES` (24), the most files of one upload of a
  screen.

## 2026-11-21 · imports (0.51.0)

- `POST /imports` (`imports`) is now in the OpenAPI document as `upload_document`, with the same
  request and answers as before: `multipart/form-data` with `kind` and one `file`; `201` with `{id,
  kind, fileName, state, duplicate}` for a new document, `200` with `duplicate: true` for a file
  already received; `400` `invalid`, `413` `too_large`, `415` `unsupported_format` (also for the kinds
  `cometa_operations` and `cometa_position`, before the size). The Payroll screen's upload is the same
  use case.
- The web's own session gets the scope `imports`, so the Payroll screen can upload through
  `POST /imports`. A token gets no new scope: it is still granted `read`, `write`, `imports` and
  `investments:read`, and `POST /imports` without `imports` is still `403`.

## 2026-11-21 · payroll (0.50.0)

- `GET /payroll/payslips` (new, `read`): the register of the Payroll page — `years` (each with `rows`:
  a payslip applied or waiting, `id` of its document, `payslipId`, `period`, `type`, `state`, `applied`,
  `amounts` as decimal strings, `leaveLeft` in hours as printed, `openWarnings`; `totals` and `averages`;
  `hasApplied`), `inbox` (documents still being read or waiting), `awaiting`, `inFlight`, `kpis`
  (`net3`, `net6`, `net12`, `taxRate` as a fraction, `ral` `{amount, basis, year}`), `applied`, `span`.
- `GET /payroll/payslips/{id}` (new, `read`): one payslip's review — `document`, `payslip`,
  `periodLabel`, `fields` in the catalogue's order (`value` in canonical form, `read` when corrected,
  `origin`, `verification`, `confidence`, `page`, `bbox`), `checks`, `warnings`, `blocking`,
  `leaveEvents` (stored once applied, foreseen before), `lines` with the role of each code, `llmFill`.
- MCP tools `get_payroll` and `get_payslip` (`id`) (new, read only): the answers of the two routes.
- `GET /payroll/codes` (new, `read`), `PUT /payroll/codes/{code}` and `DELETE /payroll/codes/{code}`
  (new, `write`, 204): the code map, with `seeded` for the codes of the reading profile.
- The writes of a payslip's review (new, `write`): `PUT /payroll/payslips/{id}/fields/{field}`
  `{value}` (canonical form; answers the review), `POST .../verify` `{acknowledgeFailures}`,
  `.../apply`, `.../reject`, `.../retry` (204), `.../reopen` (`{restored}`), `PATCH /payroll/payslips/{id}`
  `{name}` (204), `DELETE /payroll/payslips/{id}` (`{unapplied, restored}`). Errors: `not_found`;
  `invalid` (`reason` `invalid_value`, `derived_field`, `invalid_name`); `conflict` (`reason`
  `invalid_state`, `unconfirmed_inferred`, `blocking_checks`, `no_identity`, `conflict`).
- `POST /payroll/payslips/{id}/llm-fill` (new, scope `session`): «Fill with AI», `{asked, filled}`;
  `unavailable` (`llm_not_configured`, `llm_failed`). It sends the payslip's text to an external
  service, so only the web's own session calls it: a token gets 403.
- The upload of a payslip stays `POST /imports`.

## 2026-11-21 · time off and the colour of a category (0.49.0)

- `GET /timeoff/{year}` (new, `read`): the Time off page of one year — `allowance` in days, `vacation`
  and `rol` (`residual` with `basis` `payslip`, `allowance` or `unknown`, `allowanceMinutes`,
  `carriedMinutes`), `bars`, `rows` (a day: `origin` `manual` or `external`, `sync` `none`, `upsert` or
  `delete`; a payslip's month: `usagePeriod`, `hours`, `payrollPeriod`), `years`, `unrecorded`,
  `overdrawn`, `totals`, `countedThrough`, `months`, `totalAllowanceMinutes`, `allowanceMismatch`,
  `holidays`, `accrual`, and `residualInputs` and `forecastInputs` for a preview before a write. Every
  length is in minutes; `minutesPerDay` is a day.
- MCP tool `get_time_off` (`year`) (new, read only): the answer of `GET /timeoff/{year}`.
- `GET /timeoff/allowances` (new, `read`) and `PUT /timeoff/allowances/{year}` (new, `write`): the
  allowance of each year, in days; null for a part nobody states.
- `POST /timeoff/leave`, `DELETE /timeoff/leave/{id}`, `DELETE /timeoff/days/{date}`,
  `DELETE /timeoff/leave?from&to` (new, `write`): book a range, remove a row, a date or a range; each
  answers `{undo, days, removed, pending}`. `POST /timeoff/leave/undo` (new, `write`, 204) puts the
  days back. Errors: `invalid` (`reason` `invalid_input`, `range_too_long`), `conflict` (`reason`
  `not_bookable`, with `refused` `[{on, reason}]`), `not_found`.
- `GET /timeoff/holidays/countries`, `/timeoff/holidays/subdivisions?source&country`,
  `/timeoff/holidays/calendars` (new, `read`); `POST /timeoff/holidays/calendars` (201 `{id}`),
  `DELETE /timeoff/holidays/calendars/{id}`, `POST /timeoff/holidays/calendars/{id}/refresh` (new,
  `write`). Errors: `invalid`, `not_found`, `conflict` (`duplicate`, `too_many`), `unavailable`.
- The error body gains `refused` (optional), only on `not_bookable`.
- `GET /categories` (and the answers of the writes of a category): `displayColor` (new), the colour a
  category is drawn in — its own, its group's for a sub-category, or the one derived from the id.

## 2026-11-21 · interests and the projections of subscriptions (0.48.0)

- `GET /interests` (new, `read`): the Interests page — the `rules`, oldest first (`id`, `accountId`,
  `account`, `validFrom`, `validTo`, `runHour`, `tiers` `{upTo, rate}` with the rate as a plain
  percentage, `tax` as a percentage, `dayBasis`, `settlement`, `payeeMatch`, `mode`, `categoryId`,
  `state`, `accruedYtd` and `grossYtd` since 1 January, `nextPayout`), the `totals` of the year
  (`year`, `accruedYtd`, `grossYtd`) and the open `accounts` a rule can be on, with `publishable`.
- `GET /interests/{id}` (new, `read`): one rule's page — the `rule` (the row above), `category`,
  `pending`, `accruedYtd` (the settlements that start this year plus `pending`), `balance` (`synced`,
  `lastSyncedAt`, `staleForAccrual`: the reading is too old for the accrual, one hour, not the
  account's own threshold), the `settlements` reconciled with what was paid (`periodFrom`, `periodTo`,
  `settleOn`, `accruedDays`, `skippedDays`, `gross`, `tax`, `net`, `paid`, `status`, `posting`,
  `postingError`) and the latest 90 `days` (`on`, `balance`, `net`, `status`).
- MCP tools `list_interest_rules` and `get_interest_rule` (`rule_id`) (new, read only): the answers of
  the two routes, from the same descriptors.
- `POST /interests` (201 `{id}`), `PUT /interests/{id}`, `PUT /interests/{id}/state` (new, `write`).
  Rates and tax are plain percentages (`"2.75"`), band bounds decimal strings, the last band without
  one. Errors: `invalid` (`reason` `invalid`, `invalid_account`, `invalid_tiers`, `invalid_category`),
  `conflict` (`reason` `not_synced`), `not_found`.
- `POST /interests/{id}/settlements/{entryId}/posting` `{retry}` and
  `PUT /interests/{id}/settlements/{entryId}/posted` (new, `write`): «Post now» or «Retry», and «Mark as
  posted»; both answer `{posting}`. A posting that does not land is an answer, not an error.
- The tolerance of subscriptions and the rates of interests share one schema of a percentage on the
  way in (`percentInput`): nothing changes on the wire.
- `GET /subscriptions`: every entry of `projections.month` and `projections.year` has `percent`
  (new, `number | null`), the part of `balance` that `commit` takes, as a percentage with one decimal,
  truncated (`⌊commit × 1000 / balance⌋ / 10`); null when `balance` is null or not above zero. The
  MCP tool `list_subscriptions` answers it too, from the same descriptor.

## 2026-11-20 · subscriptions (0.46.0)

- `GET /subscriptions` (new, `read`): the Subscriptions page — the active `subscriptions` and the
  `inactive` ones (`id`, `name`, `state`, `categoryId`, `category`, `categoryColor`, `accountId`,
  `account`, `price`, `cycle`, `chargeOn` as entered, `nextChargeOn` not paid yet, `utility`,
  `payeeMatch`, `tolerance` as a percentage, `monthly`, `yearly`, `current` — the check of the period
  under way: `id`, `dueOn`, `state`, `expected`, `actual` — and `lastMatch` `{on, amount}`), the
  `totals` (`monthly`, `yearly`, `lowUtility` `{yearly, count}`, `next30` `{amount, until}`), the
  `alerts`, `byCategory` (`groupId`, `name`, `color`, `yearly`), `projections.month` and
  `projections.year` per paying account (`balance` in EUR, null without one or without a rate,
  `commit`, `projected`) and the `accounts` a subscription can be paid from.
- MCP tool `list_subscriptions` (new, read only): the answer of `GET /subscriptions`, from the same
  descriptor.
- `GET /subscriptions/suggestions` (new, `read`): the recurring payments no subscription covers yet
  (`key`, `name`, `price`, `cycle`, `nextChargeOn`, `accountId`, `categoryId`, `occurrences`).
- `POST /subscriptions` (201 `{id}`), `PUT /subscriptions/{id}`, `PUT /subscriptions/{id}/state`,
  `DELETE /subscriptions/{id}` (new, `write`). The price is a decimal string, the tolerance a plain
  percentage (`"2.5"`, 5 when left out). Errors: `invalid` (`reason` `invalid`, `invalid_account`,
  `invalid_category`), `conflict` (`reason` `not_cancelled`), `not_found`.

## 2026-11-20 · the budgets' percentages and the categories' board (0.45.0)

- `GET /budgets/view`: `totals.percent` (new), spent as a whole percentage of the limit, with the rule
  of a row's `percent` (rounded half-up, past 100 when over).
- `GET /budgets/{budget}`: `percent` and `remaining` (new) on every month of `history` — the rule of a
  row's `percent`, and `limit − spent`, negative when over; both null in a month without a limit.
- `GET /categories/board?from=&to=&accounts=` (new, `read`): Expenses › Categories in a period.
  `macros`, always Income, Expenses, Transfers: `macro`, `count`, `total` (signed), `in` and `out`
  (positive); `groups` (biggest first), each a line plus `only` (`total`, `count` of the movements on
  the group itself; null when none) and `children` (lines); `rest` (`count`, `total`, `in`, `out` of
  the movements without a category; null when none). A line: `id`, `name`, `parentId`, `type`,
  `color` (as drawn: its own, its group's or the palette's), `chosenColor` (null when none),
  `archived`, `canMerge`, `usage` (movements ever), `count`, `total`, `in`, `out`, `share` (0-100,
  one decimal; 0 under Transfers), `budget` (`limit`, `status` on every account in the period's last
  month; null when none) and `source` (`provider`, `name`, `names`; null when none). No MCP tool.


- `GET /pockets` (new, `read`): the Pockets page — the open pockets (`id`, `name`, `color`, `state`,
  `accountId`, `account`, `startMonth`, `target`, `monthly`, `balance`, `percent` of the target, whole,
  null without one, and `planned` `{count, total, after}`), the `archived` ones, the `totals`
  (`earmarked`, `backing` and `free`, null when a backing balance is unknown, `monthly`),
  `backingAccounts` (`id`, `name`, `free`), `nextAccrual` and the `accounts` a pocket can rest on.
- MCP tool `list_pockets` (new, read only): the answer of `GET /pockets`, from the same descriptor.
- `GET /pockets/overview` (new, `read`): Overview's tile — `total`, `monthly`, `count`.
- `GET /pockets/candidates` (new, `read`): the expenses a standalone pocket can take (`id`, `on`,
  `amount`, `payee`, `account`), newest first.
- `GET /pockets/{id}` (new, `read`): a pocket's page — its row plus `budget`, `accrued`, `spent`,
  `toGo`, `eta`, `etaMonth`, `interest` (null when unknown), `interestReason`
  (`estimate`/`no_interest_data`/`standalone`), `freeOnAccount`; `history` (`month`, `balance`, 12
  months, oldest first), `expenses` and `planned`. `not_found` for an archived pocket.
- `POST /pockets` (201 `{id}`), `PUT /pockets/{id}`, `PUT /pockets/{id}/state`,
  `POST /pockets/{id}/deposits`, `PUT` and `DELETE /pockets/{id}/expenses/{transaction}`,
  `POST /pockets/{id}/planned`, `DELETE /pockets/planned/{id}` (new, `write`). Amounts are decimal
  strings, `null` for none. Errors: `invalid` (`reason` `invalid`, `amount`, `invalid_account`,
  `future_date`, `past_date`, `not_expense`), `conflict` (`reason` `duplicate_name`, `archived`,
  `backed`, `already_linked`), `not_found`.

## 2026-11-20 · budgets (0.44.0)

- `GET /budgets?month=` (new, `read`): the answer of the MCP tool `list_budgets`, from the same
  descriptor and the same mapper — `month`, `budgets` (`categoryId`, `category`, `group`,
  `accountId`, `account`, `limit`, `spent`, `status` `over`/`near`/`on_track`, `percent`), `totals`
  and `unbudgeted`.
- `GET /budgets/view?month=` (new, `read`): the Budgets page. Each row of `list_budgets` plus `slug`,
  `name` («Group › Sub» already composed, null for «All categories»), `color`, `depth` and
  `remaining` (`limit − spent`, negative when over); `totals.remaining`, `toCategorise` (`count`,
  `amount`), the choices of «Add budget» (`categories`, `accounts`) and `firstMonth`.
- `GET /budgets/overview?month=` (new, `read`): Overview's card, the 5 budgets closest to their limit,
  the highest `percent` first, with the rows of the page.
- `GET /budgets/{budget}?month=` (new, `read`): a budget's page — `budget` (the row of the page), the
  6 months before (`history`: `month`, `limit` null without one, `spent`) and `alerts`. `not_found`
  when the budget has no limit in `month`. `{budget}` is `<category|all>_<account|all>`.
- `PUT /budgets/{budget}/limit` (`month`, `amount` as a decimal string), `POST /budgets/{budget}/stop`
  (`month`), `PUT /budgets/{budget}/alerts` (`enabled`, `thresholds`, answered sorted without
  repeats) (new, `write`). Errors: `invalid`, `not_found`.
- `month` is `YYYY-MM` or `YYYY-MM-01` on every budgets route and on `list_budgets` (which took
  `YYYY-MM` only); none is the current month. The tool's answer does not change.

## 2026-11-20 · the sign, the series' shares, the groups' counts, the macros, the archived accounts, a category's figures (0.44.0)

- `GET /transactions/spending/breakdown`: `signedAmount` (new) on every group and child, the amount
  with its sign (negative for spending). `amount`, `share` and `width` do not change.
- `GET /transactions/spending/series`: `total` (new), what the buckets add up to, and `share` (new) on
  every group, its `total` as a share of the series' `total` (0-1; 0 when the series is 0).
- `GET /transactions/view`: `facets.groups` (new), `[{ categoryId, count }]` for every group of
  categories that has sub-categories and any movement: its own movements and its sub-categories'
  (F2.5). `facets.categories` keeps each category's own count; `GET /transactions/facets` does not
  change.
- `macros` (new) on every movement of `GET /transactions/view` and `GET /transactions/{id}`: the
  macros its category may be chosen in — `["transfer"]` for a leg of a pair, otherwise
  `["expense", "transfer"]` for money out and `["income", "transfer"]` for money in.
- `GET /accounts?archived=true` (new optional parameter): the archived accounts too, in the same
  shape. Without it the answer does not change.
- `GET /categories/{id}/summary?from&to[&accounts]` (new, `read`): the figures of a category's page
  for a period, the category and its sub-categories together — `amount` (spent, received or moved
  out, positive when the money went that way), `count`, `previousAmount` and `change` against the
  period before (null when that one had no movement; `change` also when it came to 0), `perMonth`
  (null under two months), `budget` (`limit`, `overMonths` in the period; null without one),
  `children` of a group (`id`, `name`, `color`, `amount` with its sign, `share` of the macro 0-1) and
  `source` (`provider`, `name`, `names`: the source whose categories count under it; null when none).
- `GET /transactions/review`: `counts.left` (new), what is left to review: `suggested` + `open`.
- No MCP tool changes: `list_accounts` keeps no arguments.

## 2026-11-20 · the card, the chart and «To review» for the client (0.43.0)

- `GET /transactions/spending/breakdown` (new, `read`): the «By category» card on two levels, as the
  page draws it — `total`, and per group `id`, `name`, `color`, `amount` (positive), `share` of the
  total and `width` of the largest group (0-1), with its `children` measured within the group (what
  was filed on the group itself is a child under the group's name). Takes the filters of
  `GET /transactions`. `id`/`name` null for «Uncategorised»; `color` is the stored one, null when the
  category has none.
- `GET /transactions/spending/series?from&to&grain=day|month` (new, `read`): the spending chart —
  `buckets` (every day or month from `from` to `to`, today at the latest, with its `total`) and
  `groups` (`id`, `name`, `color`, `total`, `values` aligned to `buckets`, the biggest first). One
  `type`, spending when none.
- `GET /transactions/review` adds `count` and `total` (groups and single movements together) and
  `counts` (`categorised`, `suggested`, `open`) for the chosen accounts.
- `badges` (new) on every movement of `GET /transactions/view` and `GET /transactions/{id}`: the
  markers the page draws, decided by the server, in this order: `manual`, `hidden`,
  `removedUpstream`, `edited`, `transfer` or `unpaired`, `pending`. `hidden` is the person's own
  hiding only, and `edited` leaves out a category chosen where the source gives none; the fields
  `hidden` and `edited` keep their meaning, for the MCP tools.
- No MCP tool changes.

## 2026-11-20 · three fixes of transactions (0.42.0)

- `excludedCount` (new, optional): how many movements in another currency a total left out because
  there is no exchange rate for their day (decision D4); the money is then partial. Present only when
  it is above zero, in the `summary` of `GET /transactions` and of `list_transactions`, in the
  `summary` and in each month of `GET /transactions/view`, in each group of
  `GET /transactions/spending` and `get_spending`, and in `GET /summary` and `get_summary` (income,
  spending and net).
- `POST /transactions/visibility` now rebuilds the balance of each manual movement's account for every
  action, as Expenses always did. `rebuildBalances` is still accepted and has no effect: a client that
  sends it keeps working.
- The search of a payee by its key (suggestions, recurrences) gives the same key in the database as in
  the server for a no-break space (U+00A0, U+202F, U+FEFF) and a dotted capital I (U+0130).

## 2026-11-20 · the routes of transactions (rewrite plan R2)

- `GET /transactions` is served from the contract with the answer of F8. New optional filters:
  `accounts`, `category`, `categories` (`none` for «Uncategorised»), `labels`, `types` (lists
  separated by commas), `hidden`, `sort`, `direction`.
- New reads (`read`): `GET /transactions/{id}`, `/transactions/view`, `/transactions/facets`,
  `/transactions/spending?groupBy=category|macro|day|month`, `/transactions/review`,
  `/transactions/{id}/similar`, `/transactions/manual/form`, `/payees`, `/rules`, `/rules/draft`,
  `/rules/{id}/preview`, `/search` (the ⌘K palette: pockets, funds, subscriptions); `POST
  /transactions/manual/preview`, `/transactions/manual/suggestion` and `/rules/preview` write nothing.
- New writes (`write`): a movement's note and labels, its category, its visibility, its edit at the
  source; the manual movement (create with an idempotency key, change, delete, retry the send); the
  choices of «To review» with «Undo»; the merge proposals; the default groups; the rules.
- MCP: new tool `get_spending`; `list_transactions` keeps its arguments and its page of 50.
- `incomeLessExpense` (decision D3) beside `net` in the `summary` of `GET /transactions` and
  `list_transactions` and in `GET /summary`: income less spending, giroconti out. `net` is unchanged
  (every movement, giroconti included); the two differ when a giroconto has no counterpart.

## 2026-11-19 · archived doubles and the state of a connection (decision H58)

- `GET /accounts/{id}/twin` (new, `read`): `{ twin: { id, name } | null }`, the account this one
  doubles. Open: the twin that `POST /accounts/{id}/archive` would record; archived: the twin recorded.
- `POST /accounts/{id}/archive` of a double records its twin: its movements leave every total of the
  months (`GET /summary`, `GET /transactions`' summary, the MCP tools), as a hidden row does, until
  `POST /accounts/{id}/restore`. A filter on the account itself still lists and sums them.
- `GET /connections` adds `status` to each connection: `{ value, text, action }`, by the same rule as
  the web's row (`value` one of `ok`, `running`, `late`, `action`, `paused`; `action` or `null`).

## 2026-11-19 · the IBAN for the web's pages only (decision H45, option A)

- New scope `session`: the web's own session has it, and no token is ever granted it. A route that
  asks for it answers `403 insufficient_scope` to every Bearer token, whatever its scopes, also next
  to a valid cookie. No MCP tool has it (an MCP tool is a read with scope `read`).
- New, scope `session`: `GET /accounts/{id}/iban` (the account's IBAN grouped by four, or `null`) and
  `GET /accounts/{id}/switch/identifiers` (the bank's identifier of each candidate of the switch,
  masked as `IT60 •••• 3456`). Every other answer, the MCP tools and the exports still carry no IBAN,
  whole or masked.
- The enum of scopes in `GET /api-clients` and `GET /connected-apps` names `session` too; no client
  can have it.

## 2026-11-19 · the web session's own rate limit (decision H57)

- The web's session cookie on `/api/v1` has 1200 calls per minute per person; a token (Client API,
  MCP, script) keeps 120 per minute per client. `X-RateLimit-Limit` says the caller's allowance.

## 2026-11-19 · the last figures of accounts (release R2, accounts, completion)

The changes of the charts, the connection an account comes from and the counts of a switch are
fields of the API: the client works out no change between two points. A change is
`{ amount, fraction }`, as below.

- `GET /net-worth` adds `windowChange`: the last month's `netWorth` from the first known one of the
  window. Each row of `accounts` adds `seriesChange`, one change per month of `series`, each from
  the month before; the first is `{ amount: null, fraction: null }`.
- `GET /net-worth/daily` adds `windowChange`: the last day's `total` from the first known one.
- `GET /accounts/{id}/daily-balances` adds `changes`, one per day of `values`, each from the day
  before; the first is `{ amount: null, fraction: null }`.
- `GET /accounts/{id}/context` adds `connectionId`: the connection the account comes from (its row is
  in `GET /connections`), or `null`. Its `switch` adds `counts`: `matched`, `fresh`, `transfers`,
  `joined`, what «Apply» counted, 0 when it did not count one.
- No route and no MCP tool is added. No IBAN, whole or masked, in any of them.

## 2026-11-19 · the figures of accounts (release R2, accounts, completion)

Every change, share and conversion a screen of accounts shows is now a field of the API: the
client does not work them out. A change is `{ amount, fraction }`: `amount` is `null` when either
value is unknown, `fraction` is `null` also when the earlier value is zero.

- A refusal `iban_exists` or `iban_archived` (`POST /accounts`, `PATCH /accounts/{id}`) adds `other`:
  the name of the account that has the IBAN. Never the IBAN. The error body may carry `other`.
- `GET /net-worth` adds `change` (from `previousTotal`) and `yearToDate` (from the end of December
  before the year of the window's last month; `null` when that month is outside the window). Each
  row of `accounts` adds `change` (from `previous`), `yoy` (from the 13th month end back), `share`
  (of `total`, `null` for an archived account), `lastSyncedAt`, and `service` (`provider` and
  `lastSyncedAt` of the service of Investments that feeds it, or `null`).
- `GET /accounts/{id}/balances` and the MCP tool `get_account_balances` add `change` to each entry:
  from the entry before it. The oldest entry of a page has one too; only the oldest ever has `null`.
- New, scope `read`: `GET /net-worth/daily?from=&to=` (the accounts in the net worth day by day, in
  the display currency at the rate of each day, with their sum; at most the last 366 days of the
  window, cut at today), `GET /accounts/{id}/context` (provider's name, Investments, pockets,
  subscriptions, interest rules, the open switch and whether the switch is offered) and
  `GET /accounts/{id}/switch/candidates` (the accounts of the banks the switch can move it to;
  the IBAN only as `sameIban` and `otherIban`, never whole or masked).
- No MCP tool is added.

## 2026-11-19 · Security, Profile and Server in the contract (release R2, users and settings)

- New, scope `security` (capability `security`): `GET /security/sign-in`: `password`, `sso`,
  `identityProvider` (the origin of the instance's identity provider, never its path or client) and
  `twoFactorPolicy` (`required` or `optional`).
- New, scope `read` (capability `profile`): `GET /profile/options`: `timeZones` (`zone` and its
  `offset` now, as `UTC+1`) and `monthlySummaryAllowed` (false when an admin turned the monthly
  summary off for the instance).
- New, scope `admin` (capability `server`): `GET /server/diagnostics`: one row per plugin (`id`,
  `name`, `state` `up`/`down`/`never`/`incompatible`, `version`, `contract`, `at`). A plugin that
  does not answer is `down` in its row and the answer is `200`; `503` with the new error code
  `unavailable` only when the check cannot run at all.
- `GET /sessions` adds `current` to each session: true only for the session of the cookie of the
  call; always false for a Bearer token.
- `GET /server/settings` adds `oidc.environmentOrigin` (the origin of the provider the environment
  names, or `null`), `maintenance.nextVersion` and `maintenance.export` (`at`, `users`, `bytes` of
  the last export, or `null`). No secret and no value of the environment besides those origins.
- `GET /connections` adds `providerName` to each connection (what a person calls the provider). A
  refused run (`sync`, `test`, `history`, `resume`, `enable`) answers a `reason` of the contract's
  closed list `CONNECTION_REFUSALS`: `notActive` becomes `not_active`, and a code outside the list
  becomes `failed`, which is the sentence the web showed for it.
- `@ledgerly/api-contract` adds the entries `./core`, `./settings` and `./accounts`: a client imports
  the areas it calls (`import { profile } from "@ledgerly/api-contract/settings"`). `.` is unchanged.
  No MCP tool changes.

## 2026-11-19 · accounts (release R2, accounts)

- `previousNetWorth` of `GET /summary`, of `get_summary` and of the monthly mail has a value: the
  net worth at the end of the previous month, the one Overview shows the change from (decision D1).
  It was always `null`.
- `GET /accounts`, `GET`/`POST /accounts/{id}/balances` and `GET /summary` keep their answers; they
  are now served from the contract, with one serializer for the route and its MCP tool. A refusal of
  `POST /accounts/{id}/balances` adds `reason` (`future_date`, `managed_locked`, …); the status is
  the same as before.
- The balance history has one default for REST and MCP: 200 entries. `get_account_balances` without
  `limit` gives up to 200 entries (50 before). A `limit` that is not 1-200 still gives 200.
- New, scope `read` (capability `accounts`): `GET /accounts/{id}` (the settings; `hasIban` and
  `ibanFromSource`, never the IBAN), `GET /accounts/{id}/links`, `GET /accounts/{id}/dependents`,
  `GET /snapshots`, `GET /net-worth?months=&through=&includeArchived=` and
  `GET /accounts/{id}/daily-balances?from=&to=` (at most 1100 days, cut at today).
- New, scope `write`: `POST /accounts`, `PATCH /accounts/{id}` (a field left out keeps its value,
  `iban: null` removes the IBAN), `POST /accounts/{id}/archive`, `POST /accounts/{id}/restore`,
  `PUT`/`DELETE /accounts/{id}/balances/{entryId}` (a reading a person recorded),
  `POST /accounts/{id}/links`, `PUT`/`DELETE /accounts/{id}/links/{linkId}`, `POST /snapshots`,
  `POST /accounts/{id}/dependents/move`, `DELETE /accounts/{id}`, `POST /accounts/{id}/switch/check`,
  `POST /accounts/{id}/switch` and `DELETE /accounts/{id}/switch`. A refusal answers `400`, `404` or
  `409` with the code of the use case in `reason`.
- MCP: `tools/list` also lists the read tools of users and settings (`get_preferences`,
  `get_profile`, `list_categories`, `list_labels`, `list_connections`), in a new order. A tool that
  does not find what it was asked answers the text `not_found` (`get_account_balances` said
  `Account not found.`).

## 2026-11-19 · the web's session (release R2, users and settings)

- `/api/v1` also accepts the session cookie of the web, same origin: scopes `read`, `write`,
  `security`, and `admin` for an admin. A session that owes its TOTP setup, a revoked session or a
  blocked person answers `401`. A write by cookie needs `Origin` equal to the instance and the
  header `X-Ledgerly-CSRF` (`SESSION_CSRF_HEADER` of the contract), otherwise `403`. The Bearer token
  works as before and, when it is there, decides alone. No answer carries
  `Access-Control-Allow-Credentials`.
- The contract also exports `syncRuleSchema`, the shape of one rule of a schedule.

## 2026-11-19 · the preview of a schedule (release R2, users and settings)

- New `POST /api/v1/connections/{id}/schedule/preview` (`read`, capability `connections`): the body
  is a schedule as `PUT /connections/{id}/schedule` takes it; the answer is `next` (the next 5
  passes, in the person's zone, after now) and `problems` (`tooFrequent` with `day`, `first`,
  `second`; `neverRuns` and `invalidRule` with the index of the `rule`). `next` is empty when there
  is a problem or no rule. It saves nothing; another person's connection answers `404`.
- The contract exports the limits of a schedule (`MIN_SYNC_GAP_MINUTES`, `MAX_RULES`, `MAX_TIMES`,
  `LAST_DAY`, `SCHEDULE_PREVIEW_COUNT`) and `syncScheduleSchema`, the shape a client checks before
  it asks. No other route or tool changes.

## 2026-11-18 · the metadata of the instance (release R2, users and settings)

- New `GET /api/v1/meta`, without a token: `version`, `apiLevel` (1), `minClientLevel` (1),
  `capabilities` (the capabilities of the routes the instance serves, sorted) and `scopes` (the
  scopes the instance grants). No other route or tool changes.
- The OpenAPI document of the contract is generated into `docs/openapi.json`. It already describes
  the routes of users and settings that later steps serve: `capabilities` of `GET /meta` says what
  an instance serves, and each route gets its own entry here when it is served.
- New `GET /api/v1/preferences` (`read`) and `PATCH /api/v1/preferences` (`write`): the person's
  preferences; a field left out of the `PATCH` keeps its value, a new `timeZone` moves the times of
  the connections. New `GET /api/v1/profile` (`read`) and `PATCH /api/v1/profile` (`write`, `name`
  only; `409` with `reason: "sso"` when the identity provider manages the name).
- Categories and labels (`read` to list, `write` to change): `GET`/`POST /categories`,
  `PATCH`/`DELETE /categories/{id}`, `POST /categories/{id}/archive`, `POST /categories/restore`,
  `POST /categories/{id}/move`, `GET`/`POST /categories/{id}/macro-move`,
  `POST /categories/macro-move/undo`, `POST /categories/merge`, `POST /categories/merge/undo`;
  `GET`/`POST /labels`, `PATCH`/`DELETE /labels/{id}`; `GET /source-categories`,
  `PUT /source-categories/{id}`, `POST /source-categories/undo/{undoId}`,
  `POST /source-categories/{id}/keep`. A refusal of the taxonomy answers `409`
  (`reason: "duplicate"`) or `400` with its code in `reason`; an `undo` goes back as it came.
- Connections, banks, sources and plugins: `GET /connections` (`read`), `POST /connections/{id}/sync`
  (`202`), `/test`, `/history`, `/resume`, `/enable`, `PUT /connections/{id}/schedule`,
  `DELETE /connections/{id}`, `GET`/`PUT /connections/{id}/accounts`, `POST /connections/{id}/read`,
  `GET /banks?country=`, `GET /sources/{slug}/deactivation`, `POST /sources/{slug}/deactivate`,
  `POST /sources/{slug}/accounts/{externalId}/resume`, `PATCH /plugins/{pluginId}`,
  `PUT`/`DELETE /plugins/{pluginId}/credentials` (`write` for the changes). A provider of the core
  answers `409` with `reason: "core_provider"` to what only its card on the web does (connect,
  test, history, its accounts, disconnect) until it is a plugin; `capabilities` says what a
  connection offers through the API. `POST /connections` refuses every provider for now. The start
  and the renewal of a bank's access are not served yet.
- Security, people and server: `GET /sessions`, `DELETE /sessions/{id}`, `GET /api-clients`,
  `DELETE /api-clients/{clientId}`, `GET /connected-apps`, `DELETE /connected-apps/{clientId}`
  (scope `security`); `GET /people`, `POST /people/invitations`, `DELETE /people/invitations/{id}`,
  `PATCH`/`DELETE /people/{id}`, `POST /people/{id}/password-reset`, `DELETE /people/{id}/two-factor`,
  `GET /server/settings`, `PUT`/`DELETE /server/llm`, `/server/oidc`, `/server/smtp`, their
  `POST …/test`, `POST /server/backups`, `GET /server/jobs`, `POST /server/jobs/{name}/run` (scope
  `admin`, and the admin role at every call). No token is granted these scopes yet: until the
  first-party clients exist, each of these routes answers `403`. `oidc.displayName` and
  `llm.provider` (only `openai`) are settings (E8).
- New MCP tools (scope `read`), from the same descriptors and handlers as their routes, answering
  what the route answers: `get_preferences`, `get_profile`, `list_categories` (argument `archived`),
  `list_labels`, `list_connections`.

## 2026-11-14 · one pension fund model (release N6)

Funds has one kind of fund. A fund's documents are not read any more.

- `POST /api/v1/imports`: the kinds `cometa_operations` and `cometa_position` stay in the contract
  and are refused with `415 unsupported_format`. The file is not stored. `payslip` is unchanged.
- No other route or tool changes: no route and no tool returns a fund, and the deductible figure
  and the fund's documents had no field.

## 2026-10-30 · the P&L of a period (PERS-145)

`GET /api/v1/investments` and the MCP tool `list_investments` add `pnl`: the profit and loss of a
period from the engine every screen uses, so the API, the MCP and the screen quote one number. Every
field before it is unchanged.

- Query `period` (a year `YYYY` or `all`), or `from`/`to` (`YYYY-MM-DD`, they win over `period`);
  nothing is the year running. The MCP tool takes the same three as optional arguments.
- `pnl.period` (`kind`, `from`, `to`), `pnl.currency` (the display currency), `pnl.status`
  (`verified`, `stale`, `undetermined`), and the parts as decimal strings: `pnl`, `realized`,
  `unrealized` (open positions at the end of the period only; `0.00` when none is open), `income`,
  `fees`, `corrections`, `fx`; plus `transfers` between the person's own services. The parts add up
  to `pnl`; the services add up to it with `transfers`.
- `pnl.services[]`: `accountId`, `status`, `from`, `to`, `openPositions`, `display` (the same parts
  in the display currency) and `local` (in the service's own `currency`).

## 2026-10-28 · investments and returns (PERS-86)

Investments is readable from outside, behind its own scope (`docs/design/investments.md` §5.5).

- New scope `investments:read`, separate from `read`: neither implies the other. A Client API can
  take it in Settings › Security; a self-registered MCP client may ask for it and the consent page
  names it, but the registration default stays `read`. The MCP metadata
  (`/.well-known/oauth-protected-resource/api/mcp`) now lists `read` and `investments:read`; the
  API's lists `investments:read` too. A token with only `investments:read` can open the MCP and sees
  only the two tools below.
- `GET /api/v1/investments` and the MCP tool `list_investments`: every service with `accountId`,
  `name`, `category`, `provider` (catalog id: `manual`, `etoro`, `ccxt:binance`), `origin`, `mode`,
  `currency`, `value` (own currency), `displayValue`, `change30Days`, `invested`, `gain`,
  `simpleReturn`, `xirr`, `xirrStatus` (`ok`, `no_solution`, `multiple_solutions`, `unavailable`),
  `reliable`, `reliableFrom`, `weight`, `lastUpdate`; and `totals` of the portfolio in the display
  `currency` (`value`, `valuePartial`, `invested`, `gain`, `simpleReturn`, `xirr`, `xirrStatus`,
  `includesExchangeEffect`). Money is a decimal string, returns are ratios (`0.05` = 5 %). Gain and
  returns are `null` unless the service's history is complete (§2.4). The portfolio leaves out
  transfers between its own services; each flow is converted at the rate of its day.
- `GET /api/v1/investments/{accountId}/holdings` and the MCP tool `get_investment_holdings`
  (`account_id`): the open positions of one service — asset (`name`, `class`, `symbol`, `isin`,
  `currency`), `product`, `origin`, `quantity`, `unitPrice`, `priceCurrency`, `pricedOn`, `value`,
  `gain`, `weight`, `conflict`. Another person's service is `404`.
- No answer carries a key, a key check, a connection's state or last error, or a provider's
  external id.

## 2026-10-28 · investment services (PERS-83)

Investments writes the value of each investment service as the account's daily balance
(`docs/design/investments.md` §1.7). The two legacy trading platforms became two accounts (Binance,
type `crypto`; eToro, type `investment`).

- `GET /api/v1/accounts/{id}/balances` and the MCP tool `get_account_balances`: an entry's `source`
  may now also be `portfolio` (the value Investments computed). `balance` keeps its meaning: the
  account's value in its `currency`.
- `GET /api/v1/accounts` and `list_accounts` list the new accounts; `GET /api/v1/summary` and
  `get_summary` count them in `netWorth` like every other account. Today both are worth 0.

## 2026-10-28 · display currency (PERS-82)

Each account keeps its own currency; totals across accounts are converted to the user's display
currency (Settings › Profile, default `EUR`) at the ECB rate of their day
(`docs/design/investments.md` §1.8).

- `GET /api/v1/summary` and the MCP tool `get_summary`: new field `currency`, the display currency
  of `netWorth`, `previousNetWorth` and `cash`. `netWorthPartial` and `cashPartial` are now also
  `true` when an account counted has no exchange rate to that currency (it is left out, never
  counted 1:1). `income`, `expense` and `net` are unchanged: sums of the month's transactions,
  not converted.
- `GET /api/v1/accounts`, `GET /api/v1/accounts/{id}/balances` and the MCP tools `list_accounts`,
  `get_account_balances`: unchanged. `balance` is the account's own value in its `currency`.
- The MCP server's instructions now say which currency each amount is in.

With every account in EUR and the display currency EUR, every value is the same as before.
