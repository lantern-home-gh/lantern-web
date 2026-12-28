// index.ts: the products module's public surface.

export { backfillProducts, type BackfillCounts } from "./backfill";
export { repairStrayCups, type StrayCupRepair } from "./stray-cups";
export {
  DUPLICATES_QUEUE,
  NEW_PRODUCTS_QUEUE,
  checkForDuplicates,
  decideDuplicatePair,
  findLimiter,
  listDuplicatePairs,
  requestDuplicateCheck,
} from "./duplicate-checks";
export {
  MAX_PAIRS,
  candidatePairs,
  duplicatesPrompt,
  findDuplicateProducts,
  mayBeSame,
  productUses,
  type Candidate,
  type DuplicateRun,
  type Judged,
  type Pair,
} from "./duplicates";
export {
  deleteProduct,
  findOrCreateProduct,
  findOrCreateProducts,
  listProducts,
  lockItemProduct,
  mergeProductIn,
  mergeProducts,
  updateProduct,
  type ProductLock,
} from "./products";
export { relinkedLine, type StoredLine } from "./line-links";
export { splitProductIn, type ProductSplitInput } from "./splits";
export {
  decideProductSplit,
  findSplitProducts,
  listProductSplits,
  type SplitRun,
} from "./split-checks";
export { MAX_NAMES, judgeSplitNames, splitNamesPrompt, type SplitJudging } from "./split-judge";
