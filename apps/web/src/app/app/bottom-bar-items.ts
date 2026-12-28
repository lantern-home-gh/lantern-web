// bottom-bar-items.ts: what the phone's bottom bar holds for each role and a device's choice of tabs, which tab is
// current, and where the Rewards badge goes. Pure, so the CSS bar and the mobile app's native one show the same.

// The default tabs are docs/decisions/1654-bar-chores-tab.md's; choosing others, docs/decisions/1655-choose-bar-tabs.md.

import type { MemberRole } from "@app/shared";
import { contributorMayOpen } from "./contributor-pages";
import { appPath, type AppRoute } from "./router";

/** A tab the bar can hold: a section's screen, or More, which opens the sidebar's sheet with every other screen. */
export type BarTab =
  "home" | "calendar" | "chores" | "meals" | "lists" | "todos" | "photos" | "budget" | "more";

/** A screen a person can put in the bar: any tab but More, which is always last. */
export type BarChoice = Exclude<BarTab, "more">;

/** The screens to choose from: the sidebar's main ones, in its order. */
export const BAR_CHOICES: readonly BarChoice[] = [
  "home",
  "calendar",
  "chores",
  "meals",
  "lists",
  "todos",
  "photos",
  "budget",
];

/** How many screens the bar holds before More: with it, five tabs keep 44 px targets with labels on a 320 px phone. */
export const BAR_PLACES = 4;

/**
 * The screens most people get: the two opened most, then Chores, checked off through the day, and Lists, opened in a
 * hurry at the shop, in the sidebar's order.
 */
export const DEFAULT_CHOICE: readonly BarChoice[] = ["home", "calendar", "chores", "lists"];

/** The contributor's: Photos, the one screen theirs (APP-5), and More for their own pages. */
const CONTRIBUTOR_TABS: readonly BarTab[] = ["photos", "more"];

/**
 * The screens a person may put in the bar: the main ones they can open.
 *
 * @param role - The signed-in member's role; none for a login without a member.
 * @param budgetOn - Whether the budget shows (on, and in the plan); it's adults' and admins' alone (BUD-1).
 * @param photosOn - Whether the household's plan offers photos (HOST-1).
 * @returns The choices, in the sidebar's order; none for the contributor, whose bar is fixed.
 */
export function barChoices(
  role: MemberRole | null | undefined,
  budgetOn: boolean,
  photosOn = true,
): readonly BarChoice[] {
  if (role === "contributor") return [];
  const budget = budgetOn && (role === "admin" || role === "adult");
  return BAR_CHOICES.filter(
    (tab) => (tab !== "budget" || budget) && (tab !== "photos" || photosOn),
  );
}

/**
 * Reads a stored choice of screens.
 *
 * @param stored - What was kept, parsed from JSON.
 * @returns Its four screens when it's four different ones Lantern knows, else null, which means the default: nothing
 *   kept, or a value from another version or damaged.
 */
export function readBarChoice(stored: unknown): readonly BarChoice[] | null {
  if (!Array.isArray(stored) || stored.length !== BAR_PLACES) return null;
  const known: readonly string[] = BAR_CHOICES;
  const tabs = stored.filter(
    (tab): tab is BarChoice => typeof tab === "string" && known.includes(tab),
  );
  return new Set(tabs).size === BAR_PLACES ? tabs : null;
}

/**
 * The bar's screens as they show. Each one the person can't open now (the budget switched off) gives its place to the
 * first screen in the sidebar's order that isn't there already, so the bar keeps four, in their places, and the
 * choice comes back as it was once the screen does.
 *
 * @param choice - The device's choice, or null for the default.
 * @param available - What the person may choose, from {@link barChoices}.
 * @returns The screens, in order.
 */
export function shownChoice(
  choice: readonly BarChoice[] | null,
  available: readonly BarChoice[],
): BarChoice[] {
  const kept = (choice ?? DEFAULT_CHOICE).map((tab) => (available.includes(tab) ? tab : null));
  const spare = available.filter((tab) => !kept.includes(tab));
  return kept.flatMap((tab) => {
    if (tab !== null) return [tab];
    const next = spare.shift();
    return next === undefined ? [] : [next];
  });
}

/**
 * The choice with one place changed. A screen already in another place swaps with the one it replaces, so the four
 * stay different.
 *
 * @param tabs - The screens as they show.
 * @param place - The place changed, from 0.
 * @param tab - The screen chosen for it.
 * @returns The screens afterwards.
 */
export function chooseTab(tabs: readonly BarChoice[], place: number, tab: BarChoice): BarChoice[] {
  const from = tabs.indexOf(tab);
  const replaced = tabs[place];
  return tabs.map((current, at) => {
    if (at === place) return tab;
    return at === from && replaced !== undefined ? replaced : current;
  });
}

/**
 * The bar's tabs.
 *
 * @param role - The signed-in member's role; none for a login without a member.
 * @param choice - This device's choice of screens, or null for the default.
 * @param budgetOn - Whether the budget shows (on, and in the plan).
 * @param photosOn - Whether the household's plan offers photos (HOST-1).
 * @returns The tabs, in order, with More last; the contributor gets Photos and More alone.
 */
export function barTabs(
  role: MemberRole | null | undefined,
  choice: readonly BarChoice[] | null,
  budgetOn: boolean,
  photosOn = true,
): readonly BarTab[] {
  if (role === "contributor") return CONTRIBUTOR_TABS;
  return [...shownChoice(choice, barChoices(role, budgetOn, photosOn)), "more"];
}

/**
 * Where a tab goes.
 *
 * @param tab - The tab.
 * @returns Its screen's path; More's is More's own page, for a modified click, since a plain tap opens the sheet.
 */
export function barHref(tab: BarTab): string {
  return appPath(tab);
}

/**
 * Which tab is current: the one whose section is shown, or More for a screen reached through its sheet.
 *
 * @param route - Where the app is.
 * @param tabs - The bar's tabs.
 * @returns The current tab, or null when the bar holds nothing that leads there.
 */
export function barCurrent(route: AppRoute, tabs: readonly BarTab[]): BarTab | null {
  const section = tabs.find((tab) => tab === route.tab);
  if (section !== undefined) return section;
  return tabs.includes("more") ? "more" : null;
}

/**
 * The tab that carries the count of reward requests waiting: Chores, where Rewards is, when the bar holds it (as it
 * does by default), else More, whose sheet leads there.
 *
 * @param tabs - The bar's tabs.
 * @returns The tab.
 */
export function badgeTab(tabs: readonly BarTab[]): BarTab {
  return tabs.includes("chores") ? "chores" : "more";
}

/**
 * Whether the person may open what a tab leads to; the bar holds nothing else.
 *
 * @param role - The signed-in member's role.
 * @param tab - The tab.
 * @returns False for a contributor's tab outside Photos and More.
 */
export function mayOpenTab(role: MemberRole | null | undefined, tab: BarTab): boolean {
  if (role !== "contributor" || tab === "more") return true;
  return contributorMayOpen({ tab, view: [] });
}
