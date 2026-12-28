// steps.ts: the onboarding's rules in the app: the Getting started card's rows, the ticks it toasts, and the welcome's.

// Each first step the server answers, with its icon, the keys of its words, and the screen it opens; which steps a fresh
// answer has ticked, for the card's toasts; and when the welcome opens by itself, and in whose words.

// The server decides which steps a person sees and whether each is done (firstSteps in @app/core), so this only words
// and places them. An id it doesn't know, from a newer server than this bundle, is left out rather than shown blank.

import {
  FIRST_STEP_IDS,
  type FirstStepId,
  type MemberRole,
  type OnboardingStage,
  type OnboardingSteps,
} from "@app/shared";
import {
  CalendarDaysIcon,
  CalendarPlusIcon,
  ClipboardCheckIcon,
  GiftIcon,
  KeyRoundIcon,
  MonitorIcon,
  RssIcon,
  SmartphoneIcon,
  SmileIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import { addPath } from "@/lib/add-request";
import { appPath, type AppRoute } from "../router";

/** A step's title, under `app.onboarding.steps`. */
export type StepTitleKey = `${FirstStepId}.title`;

/** A step's sentence, under `app.onboarding.steps`: the child's chore-done has its own while points are off. */
export type StepDescriptionKey = `${FirstStepId}.description` | "chore-done.descriptionNoPoints";

/** A row of the card: a first step the client knows, ready to word and show. */
export interface StepRow {
  readonly id: FirstStepId;
  readonly done: boolean;
  /** The step's own icon, beside its title. */
  readonly icon: LucideIcon;
  readonly title: StepTitleKey;
  readonly description: StepDescriptionKey;
  /**
   * The screen where the step is done, often with its editor asked to open (`addPath`); null for the phone step from
   * md up, whose row opens the phone dialog (`PhoneSetupDialog`) instead.
   */
  readonly href: string | null;
}

/** What the rows depend on beyond the steps themselves. */
export interface StepRowOptions {
  /** Whether the household has points switched on (RWD-8): without them, ticking off a chore earns no stars. */
  readonly pointsOn: boolean;
  /**
   * Whether the screen is a phone's. The phone step opens More → Notifications there, to turn them on on that phone;
   * from md up it opens the phone dialog, with a code to scan.
   */
  readonly mobile: boolean;
}

/**
 * Where each step goes and its icon. A step's target never offers what its role can't do: the server answers the
 * adds (event, chore) only to admins, and a child's steps open screens they may use.
 */
const STEPS: Readonly<Record<FirstStepId, { readonly icon: LucideIcon; readonly href: string }>> = {
  event: { icon: CalendarPlusIcon, href: addPath(appPath("calendar")) },
  calendars: { icon: CalendarDaysIcon, href: appPath("more", "settings", "calendars") },
  family: { icon: UsersIcon, href: appPath("more", "settings", "family") },
  chore: { icon: ClipboardCheckIcon, href: addPath(appPath("chores")) },
  display: { icon: MonitorIcon, href: appPath("displays") },
  // On a phone; from md up the row opens the phone dialog instead (stepRows).
  phone: { icon: SmartphoneIcon, href: appPath("more", "notifications") },
  password: { icon: KeyRoundIcon, href: appPath("more", "password") },
  feed: { icon: RssIcon, href: appPath("feeds", "new") },
  // More is where Your buddy is chosen.
  buddy: { icon: SmileIcon, href: appPath("more") },
  "chore-done": { icon: ClipboardCheckIcon, href: appPath("chores") },
  goal: { icon: GiftIcon, href: appPath("chores", "rewards") },
};

/**
 * Whether an id from the wire is one this bundle knows.
 *
 * @param id - A step's id, any string a server sent.
 * @returns True for one of `FIRST_STEP_IDS`.
 */
function isKnownStep(id: string): id is FirstStepId {
  return (FIRST_STEP_IDS as readonly string[]).includes(id);
}

/**
 * The card's rows for the steps the server answered, in its order.
 *
 * @param steps - The steps from `GET /me/onboarding`, each done or not.
 * @param options - Whether points are on, and whether the screen is a phone's.
 * @returns A row per step the client knows; unknown ids are dropped. The phone step's has no `href` from md up.
 */
export function stepRows(steps: OnboardingSteps["steps"], options: StepRowOptions): StepRow[] {
  return steps.flatMap((step) => {
    if (!isKnownStep(step.id)) return [];
    const { icon, href } = STEPS[step.id];
    return [
      {
        id: step.id,
        done: step.done,
        icon,
        title: `${step.id}.title` as const,
        description:
          step.id === "chore-done" && !options.pointsOn
            ? ("chore-done.descriptionNoPoints" as const)
            : (`${step.id}.description` as const),
        href: step.id === "phone" && !options.mobile ? null : href,
      },
    ];
  });
}

/**
 * Whether a host name is the computer's own, which a phone scanning the code would look for on itself: Lantern opened
 * as `localhost` works on the computer running it, and nowhere else.
 *
 * @param hostname - The page's host name, as `location.hostname` gives it (an IPv6 address in brackets).
 * @returns True for `localhost`, `127.0.0.1`, and `[::1]`.
 */
export function isLoopbackHost(hostname: string): boolean {
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname.toLowerCase());
}

/** Each step's state in the last answer fetched from the server during this page load, by id. */
export type TickBaseline = ReadonlyMap<string, boolean>;

/**
 * The steps an answer has ticked since the last one fetched during this page load, for the card's toasts, and what
 * to compare the next answer with.
 *
 * Only answers fetched during this page load count. The offline cache restores the last page's answer, and a step
 * done since then, on another device or days ago, wasn't just done, so the first answer fetched sets the baseline
 * silently and later ones toast what turned done. A step the baseline hasn't seen, such as a child's goal that shows
 * once a reward is for them, joins it without a toast, since being done already isn't a tick.
 *
 * @param baseline - The steps as last fetched, or null before the first answer fetched during this page load.
 * @param steps - The answer on screen, in the server's order.
 * @param fetched - Whether that answer came from the server during this page load, rather than from the offline cache.
 * @returns The baseline to keep, and the ids that turned done, in the server's order.
 */
export function tickedSteps(
  baseline: TickBaseline | null,
  steps: OnboardingSteps["steps"],
  fetched: boolean,
): { readonly baseline: TickBaseline | null; readonly ticked: readonly string[] } {
  if (!fetched) return { baseline, ticked: [] };
  const next = new Map(steps.map((step) => [step.id, step.done]));
  if (baseline === null) return { baseline: next, ticked: [] };
  return {
    baseline: next,
    ticked: steps
      .filter((step) => step.done && baseline.get(step.id) === false)
      .map((step) => step.id),
  };
}

/** What decides whether the welcome opens by itself. */
export interface WelcomeGates {
  /** The person's stage as this page shows it (`useOnboardingStage`): null for none, such as an old cached `/me`. */
  readonly stage: OnboardingStage | null;
  /** Whether `/me` came from the server during this page load (`fetchedSince` in lib/onboarding.ts). */
  readonly confirmed: boolean;
  /** The member's role, or null for a login without a member. */
  readonly role: MemberRole | null;
  /** Whether the HTTPS notice (SET-5) is open, or still to be decided, as it is while the page hydrates. */
  readonly insecureNoticeOpen: boolean;
  /** Where the app is. */
  readonly route: AppRoute;
}

/**
 * Whether the welcome (SET-6) opens by itself, once, on the person's home screen.
 *
 * Every gate keeps it from interrupting or misleading:
 * - the stage must be `welcome` exactly, so a `/me` from an older server or an older offline cache, which has no
 *   stage, opens nothing;
 * - `/me` must have come from the server during this page load, so a stale offline cache never opens it after the
 *   person finished on another device, and offline it never opens by itself;
 * - a login without a member has no first run;
 * - the HTTPS notice is a modal too, and the two never stack: the welcome waits until it's closed;
 * - only the home screen, Home with no view or Photos for the contributor (whose app is Photos alone, APP-5), so a
 *   deep link from a notification, a share, or a bookmark is never interrupted: it waits until they come home.
 *
 * @param gates - The stage, whether `/me` is fresh, the role, the HTTPS notice, and the route.
 * @param gates.stage - The person's stage as this page shows it.
 * @param gates.confirmed - Whether `/me` came from the server during this page load.
 * @param gates.role - The member's role, or null without a member.
 * @param gates.insecureNoticeOpen - Whether the HTTPS notice is open or still to be decided.
 * @param gates.route - Where the app is.
 * @returns True when the welcome should be open.
 */
export function shouldOpenWelcome({
  stage,
  confirmed,
  role,
  insecureNoticeOpen,
  route,
}: WelcomeGates): boolean {
  if (stage !== "welcome" || !confirmed || role === null || insecureNoticeOpen) return false;
  const home = role === "contributor" ? "photos" : "home";
  return route.tab === home && route.view.length === 0;
}

/** The keys of the welcome's words, under `app.onboarding.welcome`, for one person. */
export interface WelcomeKeys {
  readonly title: "title" | "titleChild" | "titleContributor" | "titleDemo";
  readonly body:
    | "body.admin"
    | "body.adult"
    | "body.child"
    | "body.childNoPoints"
    | "body.contributor"
    | "body.demo";
  /** Where everything is: the sidebar from md up, the menu button on a phone. */
  readonly where: "where.desktop" | "where.phone" | "where.contributor";
  /** What Home now offers; the contributor has no first steps, so none. */
  readonly next: "next.admin" | "next.adult" | "next.child" | "next.demo" | null;
  /** The primary button. */
  readonly primary: "start" | "startChild" | "photos";
  /** Whether Skip and the line saying what it hides show: not for the contributor, whose welcome has one button. */
  readonly skip: boolean;
}

/**
 * The welcome's words for a role.
 *
 * @param role - The member's role.
 * @param options - Whether points are on, and whether the screen is a phone's.
 * @param options.pointsOn - Without points (RWD-8), a child's chores earn no stars, so their body doesn't promise any.
 * @param options.mobile - A phone has the sidebar behind the menu button, so the "where" line says so.
 * @param options.demo - In the browser demo, its visitor gets the demo's words, whatever the role.
 * @returns The keys of its title, body, lines, and buttons.
 */
export function welcomeKeys(
  role: MemberRole,
  {
    pointsOn,
    mobile,
    demo = false,
  }: { readonly pointsOn: boolean; readonly mobile: boolean; readonly demo?: boolean },
): WelcomeKeys {
  const where = mobile ? "where.phone" : "where.desktop";
  // The demo's visitor is its admin, greeted as a visitor: nothing is real, and Start over brings the family back.
  if (demo) {
    return {
      title: "titleDemo",
      body: "body.demo",
      where,
      next: "next.demo",
      primary: "start",
      skip: true,
    };
  }
  switch (role) {
    case "admin":
      return {
        title: "title",
        body: "body.admin",
        where,
        next: "next.admin",
        primary: "start",
        skip: true,
      };
    case "adult":
      return {
        title: "title",
        body: "body.adult",
        where,
        next: "next.adult",
        primary: "start",
        skip: true,
      };
    case "child":
      return {
        title: "titleChild",
        body: pointsOn ? "body.child" : "body.childNoPoints",
        where,
        next: "next.child",
        primary: "startChild",
        skip: true,
      };
    case "contributor":
      return {
        title: "titleContributor",
        body: "body.contributor",
        where: "where.contributor",
        next: null,
        primary: "photos",
        skip: false,
      };
  }
}
