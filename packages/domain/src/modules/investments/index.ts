// The public interface of this unit (docs/design/rewrite-plan/10-modularity.md §10.3, rule M7).
export { ACTIVITY_FAMILIES, describeEvent, priceText, quantityText } from "./activity";
export type { ActivityFamily } from "./activity";
export {
  MANUAL_PROVIDER,
  PORTFOLIO_PROVIDER,
  PROVIDER_SCHEDULE,
  accountTypeOf,
  connectableProvider,
  providerOf,
} from "./catalog";
export { managedSinceOf, serviceAccountIds, syncedServicesOf } from "./managed";
export { SECTION_PRESETS, legacyPeriodQuery, periodSpan, sectionPeriod, yearQuery } from "./period";
export type { Query } from "./period";
export type { HoldingPnl, PeriodParams, PnlParts, PositionAt, ServicePnl } from "./pnl";
export { periodOf as pnlPeriodOf, portfolioMeasure } from "./pnl";
export { closedGroups, contributionsOf, onCostOf, periodReturnOf } from "./positions";
export type { ClosedGroup } from "./positions";
export {
  ACTIVITY_PAGE_SIZE,
  catalogView,
  investmentOperationsExport,
  investmentsExport,
  investmentsHome,
  investmentsPnl,
  investmentsPnlView,
  investmentsPortfolio,
  investmentsSnapshot,
  serviceActivity,
  serviceDetail,
  serviceHoldings,
  serviceMovements,
  servicePnlView,
  servicePositions,
} from "./queries";
export type {
  ActivityRow,
  HoldingRow,
  InvestmentsPnl,
  InvestmentsSnapshot,
  Portfolio,
  ServiceDetail,
  ServiceSummary,
} from "./queries";
export {
  BROKER_PRODUCTS,
  PRICE_SCALE,
  PRODUCTS,
  QUANTITY_SCALE,
  RATE_SCALE,
  STALE_VALUE_DAYS,
  plainDecimal,
  unitPriceOf,
} from "./rules";
export {
  InvestmentError,
  confirmZeroReading,
  refreshPortfolioValues,
  createManualService,
  createManualServiceWithAccount,
  backfillPlan,
  confirmBasketRun,
  confirmRun,
  convertToPortfolio,
  createBasketPlan,
  createPlan,
  deletePlan,
  linkRunDebit,
  linkedPayeeKeys,
  listPastRuns,
  listPlans,
  listRuns,
  plansOfEvents,
  plansToDo,
  previewRun,
  runDuePlans,
  skipRun,
  updatePlan,
  createPortfolio,
  createPortfolioWithAccount,
  addAsset,
  assetPrices,
  hasUnpricedMarket,
  isPortfolio,
  pricedMarkets,
  revalueAfterPrices,
  setPriceMode,
  deleteOperation,
  ensureAssetSeed,
  linkAllCashLegs,
  linkTransfer,
  listInvestmentAccounts,
  reconcileHolding,
  recordOperation,
  transfersToConfirm,
  unlinkTransfer,
  readOperation,
  updateBuy,
  updateOperation,
  updateServiceUrl,
  updateServiceValue,
} from "./service";
export type {
  AssetPrice,
  Backfill,
  InvestmentAsset,
  InvestmentPlan,
  InvestmentPlanRun,
  ManualServiceInput,
  OperationForEdit,
  OperationInput,
  PastRuns,
  PlanFact,
  PlanInput,
  PreviewLine,
  PlanUpdate,
  PlanView,
  RunConfirmation,
  RunView,
} from "./service";
export {
  SyncError,
  confirmKeyRevoked,
  connectInvestmentProvider,
  readFirstFlows,
  disconnectProvider,
  investmentProviderName,
  replaceKey,
  runInvestmentPass,
  checkSyncNow,
  verifyKey,
} from "./sync";
export type { ConnectTarget } from "./sync";
export type { Xirr } from "../../shared/returns";
export { managedAccountsOfInvestments, wireInvestments } from "./ports";
