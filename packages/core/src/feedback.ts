// feedback.ts: where More → Report a bug sends people (APP_FEEDBACK_URL) and where a recipe import report goes
// (APP_IMPORT_REPORTS_URL): Lantern Home's by default, and nothing when an install sets either empty.

import { DEFAULT_FEEDBACK_URL, DEFAULT_IMPORT_REPORTS_URL } from "@app/shared";

/**
 * The feedback form's address, for the screens. Lantern makes no request to it: the person's browser opens it.
 *
 * @param value - The raw value; defaults to `process.env.APP_FEEDBACK_URL`.
 * @returns The Lantern Home form ({@link DEFAULT_FEEDBACK_URL}) when unset; null when set empty, which hides the entry,
 *   or when not an http(s) URL; else the address.
 */
export function feedbackUrl(
  value: string | undefined = process.env.APP_FEEDBACK_URL,
): string | null {
  if (value === undefined) return DEFAULT_FEEDBACK_URL;
  if (value.trim() === "") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * The intake's address, for the server and for `/household`'s `importReports`.
 *
 * @param value - The raw value; defaults to `process.env.APP_IMPORT_REPORTS_URL`.
 * @returns Lantern Home's intake ({@link DEFAULT_IMPORT_REPORTS_URL}) when unset; null when set empty, which turns the
 *   question off, or when not an http(s) URL; else the address.
 */
export function importReportsUrl(
  value: string | undefined = process.env.APP_IMPORT_REPORTS_URL,
): string | null {
  if (value === undefined) return DEFAULT_IMPORT_REPORTS_URL;
  if (value.trim() === "") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
