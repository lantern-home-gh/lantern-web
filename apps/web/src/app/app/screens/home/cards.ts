// cards.ts: where each of Home's cards leads, on the app and on a display, the arrangement and which of its cards show,
// and the part of the day the app's greeting names.

import {
  arrangeCards,
  type Dashboard,
  type DashboardCard,
  type DashboardEntry,
  type MemberRole,
  type OnboardingStage,
} from "@app/shared";
import { screenPath, type Surface } from "@/lib/navigation";
import { appPath } from "../../router";

/**
 * The screen a card's title opens (DASH-1): its module's own. A display has no Countdowns tab, so there the countdowns
 * card only shows them.
 *
 * @param surface - The app or a display.
 * @param card - The card.
 * @returns The path, or null where the surface has no such screen.
 */
export function cardPath(surface: Surface, card: DashboardCard): string | null {
  switch (card) {
    case "agenda":
      return screenPath(surface, "calendar");
    case "meals":
      return screenPath(surface, "meals");
    case "grocery":
      return screenPath(surface, "lists");
    case "todos":
      return screenPath(surface, "todos");
    case "countdowns":
      return surface === "app" ? appPath("countdowns") : null;
    case "chores":
      return screenPath(surface, "chores");
    case "photos":
      return screenPath(surface, "photos");
    case "budget":
      return surface === "app" ? appPath("budget") : null;
  }
}

/**
 * The arrangement Home lays out: the one read whenever there is one, even while a later refetch has failed, and the
 * default only when there is nothing to show and nothing coming: the read failed, as for a login without a member,
 * which has no arrangement to read (403), or it waits for the network with an empty offline cache. Checking the
 * failure first swapped a member's arrangement for the default, hidden cards shown, on one failed background refetch;
 * and a read paused offline left Home with only its greeting (#1407).
 *
 * @param data - The arrangement read, if any.
 * @param isError - Whether the latest read failed.
 * @param isPaused - Whether the read waits for the network (TanStack's `isPaused`).
 * @returns The cards in order, or undefined while the first read is under way online.
 */
export function homeArrangement(
  data: Dashboard | undefined,
  isError: boolean,
  isPaused: boolean,
): readonly DashboardEntry[] | undefined {
  if (data !== undefined) return data.cards;
  return isError || isPaused ? arrangeCards(undefined) : undefined;
}

/** The cards of the lists' modules, which the contributor doesn't have (MEM-1). */
const LIST_CARDS: ReadonlySet<DashboardCard> = new Set<DashboardCard>([
  "meals",
  "grocery",
  "todos",
]);

/**
 * The cards Home shows, in order: an arrangement's shown ones, less the meals, grocery, and to-dos cards for the
 * contributor, who has none of those screens, and This month for anyone the budget isn't open to. The photos card
 * stays: a contributor has Photos (APP-5).
 *
 * @param entries - The arrangement, complete.
 * @param role - The signed-in member's role; none on a display, which shows every card but This month.
 * @param budget - Whether This month may show: in the app, for an adult or admin, while the budget is on (BUD-6).
 * @param photos - Whether the photos card may show: while the household's plan offers photos (HOST-1).
 * @returns The cards.
 */
export function shownCards(
  entries: readonly DashboardEntry[],
  role: MemberRole | null | undefined,
  budget = false,
  photos = true,
): DashboardCard[] {
  return entries
    .filter(
      (entry) =>
        entry.visible &&
        !(role === "contributor" && LIST_CARDS.has(entry.card)) &&
        (entry.card !== "budget" || budget) &&
        (entry.card !== "photos" || photos),
    )
    .map((entry) => entry.card);
}

/**
 * Whether Home leads with the Getting started card (SET-7): in the app, while the person's stage is `checklist`, for
 * every role but the contributor, whose app is Photos. It's no card of `DASHBOARD_CARDS`, so a display, Customise,
 * and the household's arrangement never have it.
 *
 * It waits for a `/me` from the server during this page load, as the welcome does: a `/me` restored from the offline
 * cache can still say `checklist` after the person hid the card on another device, or just before a reload, and would
 * show the card until the fresh one arrived, re-dealing every card twice. A stage this page's own Hide or Undo holds
 * comes after that fetch, so it still shows at once.
 *
 * @param surface - The app or a display.
 * @param stage - The person's effective stage (`useOnboardingStage`), or null for none.
 * @param role - The signed-in member's role; none on a display or for a login without a member.
 * @param confirmed - Whether `/me` came from the server during this page load (`meConfirmed` in shell.tsx).
 * @returns True to show the card.
 */
export function showsGettingStarted(
  surface: Surface,
  stage: OnboardingStage | null,
  role: MemberRole | null | undefined,
  confirmed: boolean,
): boolean {
  return (
    surface === "app" &&
    confirmed &&
    stage === "checklist" &&
    role !== undefined &&
    role !== null &&
    role !== "contributor"
  );
}

/**
 * The part of the day a greeting names, by the household's clock: morning until noon, afternoon until six.
 *
 * @param hour - The hour, 0 to 23.
 * @returns The part.
 */
export function partOfDay(hour: number): "morning" | "afternoon" | "evening" {
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return "evening";
}
