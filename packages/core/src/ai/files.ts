// files.ts: the files AI imports read, a PDF or a photo of a paper schedule or a receipt: received and recognised by
// their first bytes, and kept under `$APP_DATA_DIR/imports/` from the upload until the worker has read them.

// A file is named for its import (`<id>.pdf`, `<id>.jpg`, ...), never for anything the uploader sent, and every path is
// built from a name that matches FILE_NAME, so nothing can reach outside the directory.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ValidationFailedError } from "../errors";
import type { LlmImage } from "../integrations/llm/client";
import { BodyTooLargeError, readCappedBytes } from "../net/read-body";

/** The largest file an import takes: a long PDF schedule, or a phone's photo. */
export const IMPORT_FILE_LIMIT = 10 * 1024 * 1024;

/** What a file is, from its first bytes: a PDF, or a photo the providers read. */
export type ImportFileKind =
  | { readonly inputType: "pdf" }
  | { readonly inputType: "image"; readonly mediaType: LlmImage["mediaType"] };

/** Each kind's file extension. */
const EXTENSIONS = {
  pdf: "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

/** A stored file's name: an import's UUID and one of the extensions above. */
const FILE_NAME =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png|webp|gif)$/;

/**
 * Whether the bytes start with the given ones.
 *
 * @param bytes - The file.
 * @param prefix - The magic bytes.
 * @param offset - Where they start.
 * @returns Whether they match.
 */
function startsWith(bytes: Uint8Array, prefix: readonly number[], offset = 0): boolean {
  return prefix.every((byte, index) => bytes[offset + index] === byte);
}

/**
 * What a file is, by its magic bytes alone; the name and type the browser sent are never trusted.
 *
 * @param bytes - The file.
 * @returns A PDF, a JPEG, PNG, WebP, or GIF photo, or null for anything else (HEIC included, which no provider reads).
 */
export function sniffImportFile(bytes: Uint8Array): ImportFileKind | null {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return { inputType: "pdf" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { inputType: "image", mediaType: "image/jpeg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { inputType: "image", mediaType: "image/png" };
  }
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { inputType: "image", mediaType: "image/webp" };
  }
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return { inputType: "image", mediaType: "image/gif" };
  }
  return null;
}

/**
 * An uploaded file as imports and receipts take it: read up to the limit and judged by its first bytes.
 *
 * @param upload - The request's body: the file's bytes.
 * @returns Its bytes and what it is.
 * @throws ValidationFailedError `file_too_large` past 10 MB, or `unsupported_file` for anything but a PDF, JPEG, PNG,
 *   WebP, or GIF.
 */
export async function receiveImportFile(
  upload: ReadableStream<Uint8Array> | null,
): Promise<{ readonly bytes: Uint8Array; readonly kind: ImportFileKind }> {
  let bytes: Uint8Array;
  try {
    // Counted as it arrives, so a body past the limit stops there rather than filling memory.
    bytes = await readCappedBytes(new Response(upload), IMPORT_FILE_LIMIT);
  } catch (error) {
    if (!(error instanceof BodyTooLargeError)) throw error;
    throw new ValidationFailedError("That file is larger than 10 MB.", "file_too_large");
  }
  const kind = sniffImportFile(bytes);
  if (kind === null) {
    throw new ValidationFailedError(
      "Lantern reads PDFs and JPEG, PNG, WebP, or GIF photos.",
      "unsupported_file",
    );
  }
  return { bytes, kind };
}

/**
 * The name an import's file is stored under.
 *
 * @param importId - The import.
 * @param kind - What the file is.
 * @returns `<id>.<extension>`.
 */
export function importFileName(importId: string, kind: ImportFileKind): string {
  return `${importId}.${EXTENSIONS[kind.inputType === "pdf" ? "pdf" : kind.mediaType]}`;
}

/**
 * A stored photo's media type, from its name.
 *
 * @param name - The stored name.
 * @returns The type the provider is told, or null for a PDF.
 */
export function importImageType(name: string): LlmImage["mediaType"] | null {
  const extension = path.extname(name).slice(1);
  const found = Object.entries(EXTENSIONS).find(([, value]) => value === extension);
  return found === undefined || found[0] === "pdf" ? null : (found[0] as LlmImage["mediaType"]);
}

/**
 * Where a stored file is.
 *
 * @param name - The stored name.
 * @param env - The environment, for APP_DATA_DIR.
 * @returns Its path under `imports/`.
 * @throws Error for a name that isn't one importFileName makes.
 */
export function importFilePath(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  if (!FILE_NAME.test(name)) throw new Error(`${name} isn't an import's file.`);
  return path.join(env.APP_DATA_DIR ?? "/data", "imports", name);
}

/**
 * Stores an import's file, written beside its name and then renamed, so the worker never reads half of one.
 *
 * Side effects: creates `imports/` and writes the file, readable by the app's user only.
 *
 * @param name - The stored name.
 * @param bytes - The file.
 * @param env - The environment.
 */
export async function writeImportFile(
  name: string,
  bytes: Uint8Array,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  const target = importFilePath(name, env);
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  const partial = `${target}.partial`;
  await writeFile(partial, bytes, { mode: 0o600 });
  await rename(partial, target);
}

/**
 * Reads an import's file.
 *
 * @param name - The stored name.
 * @param env - The environment.
 * @returns The file, or null when it is gone.
 */
export async function readImportFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await readFile(importFilePath(name, env)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/**
 * Removes an import's file once it has been read, or its import is gone.
 *
 * Side effects: deletes the file, if there is one.
 *
 * @param name - The stored name.
 * @param env - The environment.
 */
export async function removeImportFile(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<void> {
  await rm(importFilePath(name, env), { force: true });
}
