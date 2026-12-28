// pull-refresh.ts: the rules of pulling down to refresh in the app on a phone: how far the pull follows the finger, how
// far the content moves down for the indicator's band, when a touch may become a pull, and what a release does.

// The app's shell turns overscroll off (#1172), so a phone browser's own pull-to-refresh never fires, and the phone
// app's web views and an installed PWA never had one. usePullToRefresh builds it on touch events with these rules.

/** The furthest the indicator travels, in CSS pixels: the resistance curve nears it however far the finger goes. */
export const PULL_MAX_PX = 128;

/** How far the indicator must travel for a release to refresh: about 106 px of finger travel on the curve. */
export const PULL_THRESHOLD_PX = 72;

/** The least the indicator spins once released, so a quick refetch doesn't flash it. */
export const MIN_SPIN_MS = 600;

/** How long the indicator takes to spring back, when reduced motion isn't asked for. */
export const SPRING_MS = 300;

/** How long a refresh offline shows the offline notice's words before the indicator goes. */
export const OFFLINE_HOLD_MS = 1_200;

/** The band the content leaves open while a refresh spins: just tall enough for the badge, with room around it. */
export const REFRESH_BAND_PX = 64;

/** The band while a refresh spins with words under the badge, such as Offline. */
export const REFRESH_BAND_LABELLED_PX = 96;

/** A pull's phase, as `usePullToRefresh` reports it. */
export type PullPhase = "idle" | "pulling" | "refreshing";

/**
 * How tall the band under the top bar is, the indicator's height (#1786): the pull's travel while pulling, the badge's
 * band while refreshing, and nothing otherwise, which closes it after a short release or once the refresh is done.
 *
 * @param phase - The pull's phase.
 * @param distance - The pull's travel, from {@link resistedDistance} or {@link overscrollTravel}.
 * @param labelled - Whether words show under the spinning badge, which need a taller band.
 * @returns The band's height in CSS pixels.
 */
export function bandHeight(phase: PullPhase, distance: number, labelled = false): number {
  if (phase === "pulling") return distance;
  if (phase === "refreshing") return labelled ? REFRESH_BAND_LABELLED_PX : REFRESH_BAND_PX;
  return 0;
}

/**
 * How far Lantern moves the screen's content below its place, opening the band the indicator sits in, as iOS's own
 * pull to refresh does (#1786): the band's height, except while a pull rides iOS's rubber band, which already moves the
 * content by its overscroll (#1789), so moving it too would open the band twice.
 *
 * @param phase - The pull's phase.
 * @param distance - The pull's travel.
 * @param labelled - Whether words show under the spinning badge.
 * @param rubberBand - Whether the pull is iOS's own overscroll ({@link stepOverscroll}).
 * @returns The offset in CSS pixels.
 */
export function contentOffset(
  phase: PullPhase,
  distance: number,
  labelled = false,
  rubberBand = false,
): number {
  if (rubberBand && phase === "pulling") return 0;
  return bandHeight(phase, distance, labelled);
}

/**
 * How far iOS's rubber band has taken the frame past its top: WebKit reports a scroller bounced past its top as a
 * negative `scrollTop`, and that gap is the band a continued drag opens (#1789).
 *
 * @param scrollTop - The frame's `scrollTop`.
 * @returns The overscroll in CSS pixels, 0 at or below the top.
 */
export function overscrollTravel(scrollTop: number): number {
  return scrollTop < 0 ? -scrollTop : 0;
}

/** A drag that began below the top, followed in case it scrolls back past it with the finger still down (#1789). */
export interface Overscroll {
  /** The finger is still on the screen. */
  readonly down: boolean;
  /** How far past the top the rubber band holds the frame now ({@link overscrollTravel}). */
  readonly travel: number;
}

/** No drag being followed. */
export const NO_OVERSCROLL: Overscroll = { down: false, travel: 0 };

/** What happens to a followed drag: a finger down, the frame scrolling, the finger lifting, or the touch cancelled. */
export type OverscrollEvent =
  | { readonly type: "down" }
  | { readonly type: "scroll"; readonly scrollTop: number }
  | { readonly type: "lift"; readonly scrollTop: number }
  | { readonly type: "cancel" };

/**
 * One step of a drag that may ride iOS's rubber band into a pull (#1789). WebKit decides on a touch's first move
 * whether it scrolls (#1589), so a drag that began scrolling can't be claimed as a pull later; instead, while the finger
 * is down, the bounce past the top is the pull's travel, and a lift past the threshold refreshes. A bounce after the
 * finger has lifted, a fling's momentum, is ignored, as iOS's own pull ignores it.
 *
 * @param state - The drag so far.
 * @param event - What happened.
 * @returns The drag after it, and what a lift or cancel does: `refresh` past the threshold, `back` to close a band that
 *   showed, or null for nothing to do.
 */
export function stepOverscroll(
  state: Overscroll,
  event: OverscrollEvent,
): { readonly state: Overscroll; readonly release: "refresh" | "back" | null } {
  switch (event.type) {
    case "down":
      return { state: { down: true, travel: 0 }, release: null };
    case "scroll":
      return state.down
        ? { state: { down: true, travel: overscrollTravel(event.scrollTop) }, release: null }
        : { state, release: null };
    case "lift": {
      if (!state.down) return { state: NO_OVERSCROLL, release: null };
      const travel = overscrollTravel(event.scrollTop);
      const release = isArmed(travel) ? "refresh" : travel > 0 || state.travel > 0 ? "back" : null;
      return { state: NO_OVERSCROLL, release };
    }
    case "cancel":
      return { state: NO_OVERSCROLL, release: state.travel > 0 ? "back" : null };
  }
}

/**
 * How long the content takes to move to a new offset: at once while it follows the finger, or under reduced motion,
 * where it appears and goes with no spring; {@link SPRING_MS} otherwise.
 *
 * @param phase - The pull's phase.
 * @param reducedMotion - Whether reduced motion is asked for.
 * @returns The transition's length in ms.
 */
export function offsetSpringMs(phase: PullPhase, reducedMotion: boolean): number {
  return phase === "pulling" || reducedMotion ? 0 : SPRING_MS;
}

/**
 * How far the indicator follows a finger that has moved some way down: one to one at first, then less and less, nearing
 * {@link PULL_MAX_PX}, so a pull feels held back the further it goes.
 *
 * @param dy - How far the finger has moved down since the touch began, in CSS pixels.
 * @returns The indicator's travel, from 0 up to (never reaching) {@link PULL_MAX_PX}; 0 for a finger above its start.
 */
export function resistedDistance(dy: number): number {
  if (!(dy > 0)) return 0;
  return PULL_MAX_PX * (1 - Math.exp(-dy / PULL_MAX_PX));
}

/**
 * Whether a release at this travel refreshes; the indicator then says Release to refresh.
 *
 * @param distance - The indicator's travel, from {@link resistedDistance}.
 * @returns True at or past {@link PULL_THRESHOLD_PX}.
 */
export function isArmed(distance: number): boolean {
  return distance >= PULL_THRESHOLD_PX;
}

/** What a scroller the touch is inside reads: whether it scrolls up and down, and how far it's scrolled. */
export interface PullBox {
  readonly overflowY: string;
  readonly scrollTop: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}

/** Overflow values that let an element scroll. */
const SCROLLS = new Set(["auto", "scroll", "overlay"]);

/**
 * Whether a scroller under the finger is scrolled down from its top: pulling there scrolls it back up instead.
 *
 * @param boxes - The element touched and its ancestors up to the screen's frame, the frame included.
 * @returns True when any of them scrolls up and down and isn't at its top.
 */
export function scrolledAbove(boxes: readonly PullBox[]): boolean {
  return boxes.some(
    (box) => SCROLLS.has(box.overflowY) && box.scrollHeight > box.clientHeight && box.scrollTop > 0,
  );
}

/** What decides whether a touch may become a pull. */
export interface PullStart {
  /** The pull is on: the app, on a phone. */
  readonly enabled: boolean;
  /** Fingers on the screen: only one pulls; two pinch. */
  readonly touches: number;
  /** A field takes typing, so the phone's keyboard may be up. */
  readonly typing: boolean;
  /** A dialog, sheet, drawer, or full-screen mode is open. */
  readonly behindModal: boolean;
  /** A scroller under the finger isn't at its top ({@link scrolledAbove}). */
  readonly scrolled: boolean;
  /** A refresh is under way. */
  readonly refreshing: boolean;
}

/**
 * Whether a touch may become a pull: one finger, at the top of everything under it, with nothing over the screen.
 *
 * @param start - The touch and the page as it begins.
 * @returns True when a downward first move should be taken as a pull.
 */
export function mayStartPull(start: PullStart): boolean {
  return (
    start.enabled &&
    start.touches === 1 &&
    !start.typing &&
    !start.behindModal &&
    !start.scrolled &&
    !start.refreshing
  );
}

/**
 * What a touch that may become a pull does with its first move. It's decided on that move, never later: WebKit
 * decides on a touch's first move whether the browser scrolls it, so a pull claimed later couldn't stop the screen
 * scrolling, and a move cancelled then would leave the screen ignoring the touch (#1589).
 *
 * @param dx - How far the finger moved right since the touch began.
 * @param dy - How far it moved down.
 * @returns `pull` for a move down, more down than sideways; `wait` for no move yet; `release` for anything else (a move
 *   up scrolls, a sideways one swipes the chores' column tabs or the meals week).
 */
export function claimPull(dx: number, dy: number): "pull" | "wait" | "release" {
  if (dx === 0 && dy === 0) return "wait";
  return dy > 0 && dy >= Math.abs(dx) ? "pull" : "release";
}

/** What a release past the threshold does. */
export type RefreshChoice = "offline" | "reload" | "refetch";

/**
 * What a pull's release does: fresh data without losing the page, or the new version when the server runs one.
 *
 * @param state - Whether the server is out of reach, and the server's build once it differs from the page's.
 * @param state.offline - From `useOffline`.
 * @param state.newBuild - From `useNewBuild`: null while the builds match.
 * @returns `offline` to say so and refetch nothing (a reload offline would only show the cached shell); `reload` for a
 *   new build, so the pull picks up the new version; `refetch` otherwise.
 */
export function refreshChoice(state: {
  readonly offline: boolean;
  readonly newBuild: string | null;
}): RefreshChoice {
  if (state.offline) return "offline";
  return state.newBuild === null ? "refetch" : "reload";
}
