// index.ts: the links module's public surface: signed requests between two linked households.

export {
  receiveSharedAlbum,
  receiveUnsharedAlbum,
  removeLinkedAlbums,
  sendDueAlbumShares,
  shareAlbum,
  sharedAlbumSchema,
  unshareAlbum,
  unsharedAlbumSchema,
} from "./albums";
export {
  receiveSharedCalendar,
  removeLinkedCalendars,
  sendDueShares,
  shareCalendar,
  sharedCalendarSchema,
  unshareCalendar,
  unsharedCalendarSchema,
} from "./calendars";
export {
  linkKeyState,
  linkPrivateKey,
  linkPublicKey,
  replaceUnreadableLinkKey,
  type LinkKeyDeps,
} from "./keys";
export {
  acceptLinkInvitation,
  createLinkInvitation,
  linkKeyLookup,
  listLinks,
  readInvitationCode,
  receiveLinkHandshake,
  receiveUnlink,
  removeLink,
  type LinkDeps,
} from "./links";
export {
  fetchDueLinkedPhotos,
  leaveUnlistedPhotos,
  removeLeftPhotoFiles,
  type LinkedPhotoDeps,
} from "./linked-photos";
export { openSharedPhoto } from "./media";
export { fetchLinked, sendLinked, type LinkSendDeps } from "./send";
export {
  LINK_HEADERS,
  MAX_SKEW_MS,
  checkSignature,
  signRequest,
  type SignedParts,
} from "./signing";
export {
  LINK_REFUSALS,
  parseLinkedBody,
  readLinkedRequest,
  verifyLinkRequest,
  type ReceivedRequest,
} from "./verify";
