// index.ts: the rewards module's public surface: the household's reward catalog, requests for its rewards, and
// savings goals.

export { createReward, deleteReward, listRewards, updateReward } from "./rewards";
export {
  approveRedemption,
  denyRedemption,
  fulfilRedemption,
  listRedemptions,
  requestReward,
  withdrawRedemption,
} from "./redemptions";
export { clearSavingsGoal, savingsGoalsOf, setSavingsGoal } from "./goals";
export {
  noticeRewardAnswered,
  noticeRewardRequested,
  type NoticeAbout,
  type NoticeWords,
} from "./notices";
