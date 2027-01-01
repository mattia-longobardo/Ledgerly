/**
 * Pure rules of the transactions module (spec §7.2). No database, no clock of its own: every
 * function takes data and returns a decision the service applies, the same shape as
 * `modules/accounts/rules.ts`. The constants below are the vocabulary `schema.ts` builds its
 * columns and checks on.
 */
export {
  TRANSACTION_TYPES,
  TRANSACTION_STATES,
  CATEGORY_TYPES,
  TRANSFER_PROPOSAL_STATES,
  TRANSACTION_ORIGINS,
  SEND_STATES,
  CATEGORY_ORIGINS,
  categoryStateOf,
  NAME_MAX,
  RECURRENCE_BANDS,
  PROVIDER_OWNED_FIELDS,
  AUTOMATIC_CATEGORY_ORIGINS,
} from "./vocabulary";
export type {
  SendState,
  TransactionType,
  TransactionState,
  TransactionOrigin,
  CategoryState,
  CategoryType,
  MergeableField,
  Cadence,
} from "./vocabulary";
export {
  displayPayee,
  payeeKeyOf,
  isHidden,
  excludeHidden,
  CATEGORY_COLORS,
  autoCategoryColor,
  categoryColor,
  colorOfCategory,
  categoryFamily,
  treeOrder,
} from "./records";
export type { IncomingTransaction, ProviderResolution, StoredTransaction, TransactionPatch } from "./records";
export { transferPairKey, pairTransfers } from "./transfers";
export type { TransferLeg } from "./transfers";
export { IBAN_DAYS, planOwnTransfers, proposalKey, isTransferCode } from "./giroconti";
export type {
  ConvertCents,
  OwnBankText,
  OwnIban,
  OwnNames,
  OwnTransferRow,
  OwnTransferPlan,
} from "./giroconti";
export {
  resolveType,
  toNewTransaction,
  isLocallyEdited,
  keepStoredTime,
  planProviderMerge,
  planUserEdit,
  markLocallyEdited,
  markCategoryEdited,
  planUpstreamRemovals,
  pairPendingWithBooked,
  REPLACEMENT_DAYS,
} from "./merges";
export type { ReplacementRow, UserEdit, WindowRow } from "./merges";
export { cadenceOfInterval, detectRecurrences } from "./recurrences";
export type { RecurrenceInput } from "./recurrences";
export { matchesMovement } from "./matching";
export type { MovementRule } from "./matching";
export { typeByMacro, macrosFor } from "./macros";
export type { TypedMovement } from "./macros";
export { ROW_BADGES, badgesOf } from "./badges";
export type { BadgeSource, RowBadge } from "./badges";
export {
  categoryBreakdown,
  groupedBreakdown,
  spendingLayers,
  spendingBuckets,
  reviewTotals,
  groupCounts,
} from "./breakdown";
export type { BreakdownBar, BreakdownGroup } from "./breakdown";
export { normalizeIban } from "../../../platform/iban";
