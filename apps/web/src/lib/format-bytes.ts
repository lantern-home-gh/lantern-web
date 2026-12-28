// format-bytes.ts: a size in bytes as people read it, "1.2 GB", in the locale's own words and digits.

/** Intl's byte units, smallest first, each 1,000 of the one before, as disks are sold and `df -H` counts. */
const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte", "petabyte"] as const;

/**
 * Formats a size in the largest unit it has a whole one of, with one decimal under 10 of that unit.
 *
 * @param bytes - The size.
 * @param locale - The locale to format in.
 * @returns Such as "512 bytes", "3.4 MB", or "120 GB".
 */
export function formatBytes(bytes: number, locale: string): string {
  let unit = 0;
  let value = Math.max(0, bytes);
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: UNITS[unit],
    maximumFractionDigits: unit > 0 && value < 10 ? 1 : 0,
    // Bytes in full: the short form is "0 byte" in English, where the larger units' short forms read well.
    unitDisplay: unit === 0 ? "long" : "short",
  }).format(value);
}
