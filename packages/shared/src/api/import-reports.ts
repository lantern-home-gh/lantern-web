// import-reports.ts: a report of how someone corrected a recipe import from a link: what the editor asks its server to
// send, and what the server sends Lantern Home's intake, cut to the intake's limits.

// FB-5 (docs/decisions/2025-import-corrections.md). The server builds the report from what it kept of the import and the
// recipe as saved, so the browser names only the recipe and a note. The limits keep the intake's body under 160 KB.
import * as z from "zod";
import type { ImportCounts, ImportedText } from "../recipes/import-corrections";

/** Lantern Home's intake: the server's while `APP_IMPORT_REPORTS_URL` is unset. */
export const DEFAULT_IMPORT_REPORTS_URL = "https://my.lanternhome.app/api/import-reports";

/** The sites whose posts Lantern reads by their captions, then every other site. */
export const IMPORT_REPORT_SITES = ["tiktok", "instagram", "facebook", "youtube", "web"] as const;

export type ImportReportSite = (typeof IMPORT_REPORT_SITES)[number];

/** The longest of each part of a report, as the intake takes them (lantern-cloud #181). */
export const IMPORT_REPORT_LIMITS = {
  link: 2000,
  title: 200,
  ingredientLines: 60,
  ingredientLine: 300,
  steps: 30,
  step: 1500,
  caption: 5000,
  note: 1000,
} as const;

const L = IMPORT_REPORT_LIMITS;

/**
 * A link as a URL, when it's an http(s) one.
 *
 * @param link - The link.
 * @returns The URL, or null.
 */
function httpUrl(link: string): URL | null {
  // NOTE: URL.canParse is missing from the older web views a phone app may still run in, hence the try.
  try {
    const url = new URL(link);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Hosts by site, a subdomain of each counting too (`m.facebook.com`, `vm.tiktok.com`). */
const SITE_HOSTS: Readonly<Record<Exclude<ImportReportSite, "web">, readonly string[]>> = {
  tiktok: ["tiktok.com"],
  instagram: ["instagram.com"],
  facebook: ["facebook.com", "fb.watch"],
  youtube: ["youtube.com", "youtu.be"],
};

/**
 * The site a link is on, for the report and its usage event.
 *
 * @param link - The link.
 * @returns The site, or `web` for any other, or for something that isn't a link.
 */
export function importReportSite(link: string): ImportReportSite {
  const host = httpUrl(link)?.hostname.toLowerCase();
  if (host === undefined) return "web";
  for (const [site, hosts] of Object.entries(SITE_HOSTS)) {
    if (hosts.some((known) => host === known || host.endsWith(`.${known}`))) {
      return site as ImportReportSite;
    }
  }
  return "web";
}

/** Body of POST /api/v1/recipes/import-reports: the recipe whose import was corrected, and the person's note. */
export const importReportRequestSchema = z.strictObject({
  recipeId: z.uuid(),
  note: z.string().trim().max(L.note).optional(),
});

export type ImportReportRequest = z.infer<typeof importReportRequestSchema>;

/** A recipe's title and lines as a report carries them; `cut` says whether any were left out or shortened to fit. */
export interface ImportReportText {
  readonly title: string | null;
  readonly ingredientLines: readonly string[];
  readonly steps: readonly string[];
  readonly cut: boolean;
}

/** What the server sends the intake. */
export interface ImportReport {
  readonly version: string;
  readonly link: string;
  readonly site: ImportReportSite;
  /** `imported`: a recipe was saved; `no_recipe`: manual entry opened with what was found. */
  readonly outcome: "imported" | "no_recipe";
  /** `person`: someone pressed Send; `household`: the household's Help improve recipe import sent it. */
  readonly sentBy: "person" | "household";
  /** A post's caption as it was read; null for a page with recipe data. */
  readonly caption: string | null;
  readonly read: ImportReportText & {
    readonly servings: number | null;
    readonly photo: boolean;
  };
  readonly saved: ImportReportText;
  readonly counts: ImportCounts;
  /** A person's note; never on one the household sent. */
  readonly note?: string;
}

/**
 * A recipe's title and lines cut to the report's limits: lines and steps past their counts left out and each one past
 * its length shortened, which `cut` then says.
 *
 * @param text - The title and lines, whole.
 * @returns Them as a report carries them.
 */
export function reportText(text: ImportedText): ImportReportText {
  let cut = false;
  const fit = (lines: readonly string[], count: number, length: number) => {
    if (lines.length > count) cut = true;
    return lines.slice(0, count).map((line) => {
      if (line.length <= length) return line;
      cut = true;
      return line.slice(0, length);
    });
  };
  const title = text.title === null ? null : text.title.slice(0, L.title);
  if (title !== text.title) cut = true;
  const ingredientLines = fit(text.ingredientLines, L.ingredientLines, L.ingredientLine);
  const steps = fit(text.steps, L.steps, L.step);
  return { title, ingredientLines, steps, cut };
}

/**
 * Why a report wasn't sent, as codes the editor words: the install turned reports off, the person (or the intake) has
 * had enough for now, the intake couldn't be reached or refused it, the import has no correction to report (none kept,
 * or its save changed nothing it read), or it was reported before.
 */
export const IMPORT_REPORT_ERROR_CODES = [
  "import_reports_off",
  "too_many_reports",
  "report_not_sent",
  "nothing_to_report",
  "already_reported",
] as const;

export type ImportReportErrorCode = (typeof IMPORT_REPORT_ERROR_CODES)[number];
