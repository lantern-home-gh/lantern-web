// index.ts: the Immich module's public surface: the household's connection to its Immich server, the albums it
// shows, and the sync that keeps their photos in step.

export {
  connectImmich,
  disconnectImmich,
  getImmichConnection,
  setImmichUploadsAlbum,
  setImmichVideos,
  storedImmichClient,
  syncImmichNow,
  type ImmichDependencies,
} from "./connection";
export { freeAlbumName, linkImmichAlbum, listImmichAlbums, unlinkImmichAlbum } from "./albums";
export {
  IMMICH_SYNC_MINUTES,
  syncDueImmich,
  syncImmich,
  type ImmichSyncOptions,
  type ImmichSyncResult,
} from "./sync";
