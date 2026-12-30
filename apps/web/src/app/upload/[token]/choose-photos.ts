// choose-photos.ts: which of the files a relative chose the upload page sends: photos only, ten at a time.

/** The most photos the page sends in one go. */
export const PHOTOS_AT_A_TIME = 10;

/** What a relative chose, sorted out before anything is sent. */
export interface ChosenPhotos {
  /** The files to send, in the order chosen. */
  readonly photos: readonly File[];
  /** How many files were left out: videos, and anything else that isn't a photo. */
  readonly leftOut: number;
  /** More than {@link PHOTOS_AT_A_TIME} photos, so none are sent until fewer are chosen. */
  readonly tooMany: boolean;
}

/** Nothing chosen yet. */
export const NOTHING_CHOSEN: ChosenPhotos = { photos: [], leftOut: 0, tooMany: false };

/**
 * Sorts out the files a relative chose. The picker's `accept` only suggests photos, and a relative can still pick a
 * video through it, which would otherwise be sent, up to 25 MB of it, before the server refused it.
 *
 * Too many photos are held back whole rather than cut to the first ten: a phone names its photos so that nobody could
 * tell which ones were left for the next go.
 *
 * @param files - The files from the picker.
 * @returns The photos, how many files were left out, and whether the photos are too many.
 */
export function choosePhotos(files: Iterable<File>): ChosenPhotos {
  const chosen = [...files];
  // A file without a type stays: some browsers don't know HEIC, and the server judges every file by its bytes.
  const photos = chosen.filter((file) => file.type === "" || file.type.startsWith("image/"));
  return {
    photos,
    leftOut: chosen.length - photos.length,
    tooMany: photos.length > PHOTOS_AT_A_TIME,
  };
}
