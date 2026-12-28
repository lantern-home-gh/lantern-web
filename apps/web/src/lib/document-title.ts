// document-title.ts: the browser tab's title for the screen on show, "Products · Lists · Lantern", so each screen of the
// app's single page has a title of its own (WCAG 2.4.2), and a screen reader announces where a navigation landed.

// The shells name the section (`useSectionTitle`), and a page under it names itself by its heading
// (`useDocumentTitle`, which `ScreenTitle` calls); the page's name wins, and a section's own screen needs none.

"use client";

import { useEffect } from "react";

/** What goes between a title's parts. */
const SEPARATOR = " · ";

/**
 * Builds the tab's title: the page, then its section, then the document's own title, each named once.
 *
 * @param base - The document's own title from the root layout, such as "Lantern".
 * @param section - The shell's section, such as "Lists"; undefined or empty when no shell names one.
 * @param page - The page's own heading, such as "Products"; undefined or empty on a section's own screen.
 * @returns "Products · Lists · Lantern"; "Lists · Lantern" for a section's own screen or a page named as its section
 *   is; the base alone when neither is named.
 */
export function documentTitle(
  base: string,
  section: string | undefined,
  page: string | undefined,
): string {
  const parts = [page, section, base].filter(
    (part): part is string => part !== undefined && part !== "",
  );
  return parts.filter((part, index) => part !== parts[index - 1]).join(SEPARATOR);
}

/** Who names a part of the title: a shell its section, or a page under it itself. */
export type TitleKind = "section" | "page";

/** One name a mounted page or shell has claimed: an object, so that its release removes this one and no other. */
interface Claim {
  readonly name: string;
}

// The document's own title from the root layout, read once, so the names go in front of it and never pile up.
let base: string | undefined;
// The names claimed now, in the order they were claimed; the latest of each kind counts. NOTE: children's effects run
// before their parents', so the order of claims says nothing about nesting, and a page's name set straight on
// `document.title` would be overwritten by its shell's in the same commit (#1401). The kind says it instead: a page
// always wins over a section, whichever claimed first.
const claims: Record<TitleKind, Claim[]> = { section: [], page: [] };

/** Writes the title for the claims standing now. */
function apply(): void {
  base ??= document.title;
  document.title = documentTitle(base, claims.section.at(-1)?.name, claims.page.at(-1)?.name);
}

/**
 * Claims a part of the tab's title until the returned function releases it; the hooks below are its callers.
 *
 * @param kind - Whether the name is a section's or a page's.
 * @param name - The name.
 * @returns The release, for an effect's cleanup.
 * Side effects: sets `document.title` now and on release.
 */
export function claimTitle(kind: TitleKind, name: string): () => void {
  const entry: Claim = { name };
  claims[kind].push(entry);
  apply();
  return () => {
    const at = claims[kind].indexOf(entry);
    if (at >= 0) claims[kind].splice(at, 1);
    apply();
  };
}

/**
 * Names the page on show in the tab while it's mounted, in front of its section's name: a page under a section calls
 * it with its own heading.
 *
 * @param page - The page's heading, such as "Products"; undefined claims nothing (a record still loading, say), which
 *   leaves the section's name.
 * Side effects: sets `document.title`, and again when the page unmounts or its name changes.
 */
export function useDocumentTitle(page: string | undefined): void {
  useEffect(() => (page === undefined ? undefined : claimTitle("page", page)), [page]);
}

/**
 * Names the shell's section in the tab while it's mounted: the whole title on the section's own screen, and after the
 * page's name on a page that names itself.
 *
 * @param section - The section's name, such as "Lists".
 * Side effects: sets `document.title`, and again when the shell unmounts or the section changes.
 */
export function useSectionTitle(section: string): void {
  useEffect(() => claimTitle("section", section), [section]);
}
