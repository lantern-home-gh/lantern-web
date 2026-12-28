// index.ts: the list sync module's public surface: mirroring a Lantern list one way into another service's list.

export {
  createListSync,
  listListSyncs,
  removeListSync,
  syncListSyncNow,
  testListSyncConnection,
  type ListSyncDependencies,
} from "./manage";
export { matchAdded, planMirror, type MirrorPlan, type WantedItem } from "./mirror";
export {
  LIST_SYNC_SWEEP_MINUTES,
  LIST_SYNC_TOKEN_PURPOSE,
  syncDueLists,
  syncListSync,
  syncTargetFor,
  type ListSyncOptions,
  type ListSyncResult,
  type SyncConnection,
} from "./sync";
export type { RemoteItem, RemoteList, SyncTarget } from "./target";
