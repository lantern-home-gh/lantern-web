// index.ts: the photos module's public surface: recipe photos, the media route, the library, and the display
// rendition's size.

export { listAlbums } from "./albums";
export { openMedia, openPhotoFile, type ByteRange, type OpenedMedia } from "./media";
export { listPhotos, updatePhoto } from "./library";
export {
  DEFAULT_DISPLAY_SIZE,
  MAX_DISPLAY_SIZE,
  displayRenditionSize,
  renditionSizeFor,
  type ReportedScreen,
} from "./display-size";
export {
  PhotoStoreError,
  storeRecipePhoto,
  type PhotoStoreFailure,
  type StoredPhoto,
} from "./store";
export {
  PICTURE_UPLOAD_LIMIT,
  pictureFor,
  pictureLimiter,
  receivePhoto,
  uploadPicture,
  type UploadDeps,
} from "./pictures";
