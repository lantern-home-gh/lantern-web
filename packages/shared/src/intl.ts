// intl.ts: the household's locale and time zone on the wire. Both are validated with the runtime's own Intl data, which
// is what will format with them.

import * as z from "zod";

// An IANA zone such as Europe/London or America/Argentina/Buenos_Aires, or UTC. Offsets such as +01:00, which Intl also
// accepts, are refused: a household needs a zone with DST rules, not a fixed offset.
const IANA_ZONE = /^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/;

/**
 * Whether a string names a time zone this runtime knows.
 *
 * @param id - The candidate, such as `Europe/London`.
 * @returns True for an IANA zone name (or `UTC`) that `Intl` accepts.
 */
export function isTimeZone(id: string): boolean {
  if (!IANA_ZONE.test(id)) return false;
  try {
    // A zone Intl doesn't know throws here.
    return new Intl.DateTimeFormat("en", { timeZone: id }).resolvedOptions().timeZone !== "";
  } catch {
    return false;
  }
}

/**
 * Whether a string is a well-formed BCP 47 language tag, such as `en`, `en-GB`, or `pt-BR`.
 *
 * @param tag - The candidate.
 * @returns True when `Intl` can canonicalize it. Well-formed, not necessarily one with locale data: formatting falls
 *   back gracefully for a tag without data, while a malformed tag throws.
 */
export function isLocale(tag: string): boolean {
  try {
    return Intl.getCanonicalLocales(tag).length === 1;
  } catch {
    return false;
  }
}

/** An IANA time zone name, as the household's zone. */
export const timeZoneSchema = z
  .string()
  .max(64)
  .refine(isTimeZone, { message: "Not a known time zone" });

/** A BCP 47 language tag, as the household's locale. */
export const localeSchema = z.string().max(35).refine(isLocale, { message: "Not a valid locale" });
