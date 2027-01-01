// listing.ts: reads a page of a bucket's listing (ListObjectsV2), which comes as XML.

// What isn't a whole, well-formed page is refused rather than read as far as it goes: the nightly sweep acts on what
// it's told is in the bucket, and a page that looks empty or ends early would mislead it.

import { Temporal } from "@app/shared";

/** An object in a listing. */
export interface S3Entry {
  readonly key: string;
  readonly size: number;
  /** When it was written, by the service's clock. A copy's is the copy's own. */
  readonly lastModified: Temporal.Instant;
}

/** A page of a listing. */
export interface S3Page {
  readonly entries: readonly S3Entry[];
  /** What to ask for the next page with; null on the last. */
  readonly next: string | null;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

/**
 * The text of an element that holds only text.
 *
 * @param xml - The XML around it.
 * @param name - The element's name.
 * @returns Its text, entities read; null when there's no such element.
 */
function textOf(xml: string, name: string): string | null {
  const text = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];
  if (text === undefined) return null;
  return text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, decimal, hex, entity) => {
    if (typeof entity === "string") return ENTITIES[entity] ?? whole;
    return String.fromCodePoint(
      typeof hex === "string" ? Number.parseInt(hex, 16) : Number(decimal),
    );
  });
}

/**
 * Reads a page.
 *
 * @param xml - The answer's body.
 * @param prefix - The prefix asked for.
 * @param after - The token the page was asked for with.
 * @returns The page; null for anything but a whole page of keys under the prefix.
 */
export function readPage(xml: string, prefix: string, after?: string): S3Page | null {
  const body = /<ListBucketResult[^>]*>([^]*)<\/ListBucketResult>\s*$/.exec(xml)?.[1];
  if (body === undefined) return null;
  const [head = "", ...contents] = body.split("<Contents>");
  const entries: S3Entry[] = [];
  for (const content of contents) {
    const key = textOf(content, "Key");
    const size = textOf(content, "Size") ?? "";
    const lastModified = instantOf(textOf(content, "LastModified"));
    // A service that ignored the prefix would hand over other installs' objects, to be swept away.
    if (key?.startsWith(prefix) !== true || !/^\d+$/.test(size) || lastModified === null) {
      return null;
    }
    entries.push({ key, size: Number(size), lastModified });
  }
  // The elements beside the objects, which services put before or after them.
  const around = head + (contents.at(-1)?.split("</Contents>")[1] ?? "");
  const truncated = textOf(around, "IsTruncated");
  if (truncated === "false") return { entries, next: null };
  const next = textOf(around, "NextContinuationToken");
  // The same token again would read the same page for ever.
  if (truncated !== "true" || next === null || next === "" || next === after) return null;
  return { entries, next };
}

/**
 * Reads an answer's `Date` header.
 *
 * @param header - Such as `Sat, 24 May 2031 00:00:00 GMT`.
 * @returns The instant, or null when there is none to read.
 */
export function dateOf(header: string | null): Temporal.Instant | null {
  // eslint-disable-next-line no-restricted-syntax -- Temporal doesn't read HTTP's form; no arithmetic happens here.
  const at = Date.parse(header ?? "");
  return Number.isNaN(at) ? null : Temporal.Instant.fromEpochMilliseconds(at);
}

/**
 * Reads a time.
 *
 * @param text - Such as `2031-05-24T00:00:00.000Z`.
 * @returns The instant, or null when it isn't one.
 */
function instantOf(text: string | null): Temporal.Instant | null {
  try {
    return Temporal.Instant.from(text ?? "");
  } catch {
    return null;
  }
}
