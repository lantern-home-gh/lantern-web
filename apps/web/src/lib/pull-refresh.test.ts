// pull-refresh.test.ts: pull down to refresh's rules: the curve and threshold, when a touch becomes a pull, what a
// release does, and how far the content moves down for the indicator's band.

import { describe, expect, it } from "vitest";
import {
  bandHeight,
  claimPull,
  contentOffset,
  isArmed,
  mayStartPull,
  NO_OVERSCROLL,
  offsetSpringMs,
  overscrollTravel,
  PULL_MAX_PX,
  PULL_THRESHOLD_PX,
  REFRESH_BAND_LABELLED_PX,
  REFRESH_BAND_PX,
  refreshChoice,
  resistedDistance,
  scrolledAbove,
  SPRING_MS,
  stepOverscroll,
  type PullStart,
} from "./pull-refresh";

describe("resistedDistance", () => {
  it("is nothing for no move or a move up", () => {
    expect(resistedDistance(0)).toBe(0);
    expect(resistedDistance(-40)).toBe(0);
    expect(resistedDistance(Number.NaN)).toBe(0);
  });

  it("APP-2: follows the finger nearly one to one at first, then less and less", () => {
    expect(resistedDistance(10)).toBeGreaterThan(9.5);
    expect(resistedDistance(10)).toBeLessThan(10);
    const early = resistedDistance(40) - resistedDistance(20);
    const late = resistedDistance(220) - resistedDistance(200);
    expect(late).toBeLessThan(early / 3);
  });

  it("never passes its furthest travel however far the finger goes", () => {
    expect(resistedDistance(5_000)).toBeLessThanOrEqual(PULL_MAX_PX);
    expect(resistedDistance(5_000)).toBeGreaterThan(PULL_MAX_PX - 1);
  });

  // The threshold must be reachable with a comfortable pull on a phone: about a thumb's travel, not the screen's height.
  it("APP-2: reaches the threshold at about 106 px of finger travel", () => {
    expect(isArmed(resistedDistance(100))).toBe(false);
    expect(isArmed(resistedDistance(110))).toBe(true);
    expect(PULL_THRESHOLD_PX).toBeLessThan(PULL_MAX_PX);
  });
});

describe("isArmed", () => {
  it("arms at the threshold and past it", () => {
    expect(isArmed(PULL_THRESHOLD_PX - 0.1)).toBe(false);
    expect(isArmed(PULL_THRESHOLD_PX)).toBe(true);
  });
});

describe("scrolledAbove", () => {
  const box = { overflowY: "auto", scrollTop: 0, scrollHeight: 2_000, clientHeight: 600 };

  it("is false at the top of every scroller under the finger", () => {
    expect(scrolledAbove([box, { ...box, overflowY: "scroll" }])).toBe(false);
    expect(scrolledAbove([])).toBe(false);
  });

  // To-dos scrolls within itself, inside the screen's frame: a pull there scrolls the list up instead.
  it("APP-2: is true when a list under the finger is scrolled down, though the frame is at its top", () => {
    expect(scrolledAbove([{ ...box, scrollTop: 30 }, box])).toBe(true);
  });

  it("ignores an element that doesn't scroll up and down", () => {
    expect(scrolledAbove([{ ...box, overflowY: "visible", scrollTop: 30 }])).toBe(false);
    expect(scrolledAbove([{ ...box, overflowY: "hidden", scrollTop: 30 }])).toBe(false);
    expect(scrolledAbove([{ ...box, scrollHeight: 600, scrollTop: 30 }])).toBe(false);
  });
});

describe("mayStartPull", () => {
  const ready: PullStart = {
    enabled: true,
    touches: 1,
    typing: false,
    behindModal: false,
    scrolled: false,
    refreshing: false,
  };

  it("APP-2: lets one finger at the top of the screen pull", () => {
    expect(mayStartPull(ready)).toBe(true);
  });

  it("APP-2: never starts off a phone, from two fingers, a scrolled list, a sheet or dialog, or with the keyboard up", () => {
    expect(mayStartPull({ ...ready, enabled: false })).toBe(false);
    expect(mayStartPull({ ...ready, touches: 2 })).toBe(false);
    expect(mayStartPull({ ...ready, scrolled: true })).toBe(false);
    expect(mayStartPull({ ...ready, behindModal: true })).toBe(false);
    expect(mayStartPull({ ...ready, typing: true })).toBe(false);
  });

  it("never starts a second refresh while one runs", () => {
    expect(mayStartPull({ ...ready, refreshing: true })).toBe(false);
  });
});

describe("claimPull", () => {
  it("waits for a first move that goes nowhere", () => {
    expect(claimPull(0, 0)).toBe("wait");
  });

  it("claims a first move down, more down than sideways", () => {
    expect(claimPull(0, 3)).toBe("pull");
    expect(claimPull(-2, 4)).toBe("pull");
    expect(claimPull(3, 3)).toBe("pull");
  });

  // The chores' column tabs and the meals week page by a sideways swipe, and a move up scrolls the screen.
  it("APP-2: lets a sideways swipe or a move up go to the screen", () => {
    expect(claimPull(6, 2)).toBe("release");
    expect(claimPull(-6, 2)).toBe("release");
    expect(claimPull(0, -3)).toBe("release");
    expect(claimPull(4, 0)).toBe("release");
  });
});

describe("refreshChoice", () => {
  it("APP-2: refetches while the page's build is the server's", () => {
    expect(refreshChoice({ offline: false, newBuild: null })).toBe("refetch");
  });

  it("APP-2: reloads for a new build on the server", () => {
    expect(refreshChoice({ offline: false, newBuild: "b2" })).toBe("reload");
  });

  // A reload offline would show only the service worker's shell, or nothing in the phone app.
  it("APP-2: says it's offline and does neither while the server is out of reach", () => {
    expect(refreshChoice({ offline: true, newBuild: null })).toBe("offline");
    expect(refreshChoice({ offline: true, newBuild: "b2" })).toBe("offline");
  });
});

describe("contentOffset", () => {
  // #1786: the content follows the finger down, opening a band the indicator sits in, rather than the indicator
  // drawing over a still screen.
  it("follows the pull's travel while pulling", () => {
    expect(contentOffset("pulling", 0)).toBe(0);
    expect(contentOffset("pulling", resistedDistance(80))).toBe(resistedDistance(80));
    expect(contentOffset("pulling", resistedDistance(400))).toBeLessThan(PULL_MAX_PX);
  });

  it("holds a band just tall enough for the badge while refreshing, taller with words under it", () => {
    expect(contentOffset("refreshing", PULL_THRESHOLD_PX)).toBe(REFRESH_BAND_PX);
    expect(contentOffset("refreshing", PULL_THRESHOLD_PX, true)).toBe(REFRESH_BAND_LABELLED_PX);
    expect(REFRESH_BAND_PX).toBeLessThan(PULL_THRESHOLD_PX);
  });

  it("closes the band once idle: after a short release, and once the refresh is done", () => {
    expect(contentOffset("idle", 0)).toBe(0);
    expect(contentOffset("idle", 0, true)).toBe(0);
  });
});

describe("offsetSpringMs", () => {
  it("moves with the finger at once, and springs back or into the band otherwise", () => {
    expect(offsetSpringMs("pulling", false)).toBe(0);
    expect(offsetSpringMs("refreshing", false)).toBe(SPRING_MS);
    expect(offsetSpringMs("idle", false)).toBe(SPRING_MS);
  });

  it("never springs under reduced motion: the band appears and goes", () => {
    expect(offsetSpringMs("pulling", true)).toBe(0);
    expect(offsetSpringMs("refreshing", true)).toBe(0);
    expect(offsetSpringMs("idle", true)).toBe(0);
  });
});

describe("bandHeight and a rubber band's offset", () => {
  // #1789: a drag riding iOS's bounce already has its content moved by the browser, so only the band opens.
  it("opens the band by the overscroll without moving the content while a pull rides the rubber band", () => {
    expect(bandHeight("pulling", 50)).toBe(50);
    expect(contentOffset("pulling", 50, false, true)).toBe(0);
  });

  it("holds the badge's band once a rubber band's pull is released into a refresh", () => {
    expect(contentOffset("refreshing", PULL_THRESHOLD_PX, false, true)).toBe(REFRESH_BAND_PX);
    expect(bandHeight("refreshing", PULL_THRESHOLD_PX, true)).toBe(REFRESH_BAND_LABELLED_PX);
  });
});

describe("overscrollTravel", () => {
  it("is how far a negative scrollTop has taken the frame past its top, and nothing at or below it", () => {
    expect(overscrollTravel(-40)).toBe(40);
    expect(overscrollTravel(0)).toBe(0);
    expect(overscrollTravel(300)).toBe(0);
  });
});

describe("stepOverscroll", () => {
  const down = stepOverscroll(NO_OVERSCROLL, { type: "down" }).state;

  // #1789: scrolled down, a drag up to the top that keeps pulling with the finger down refreshes, as in iOS.
  it("follows the bounce while the finger is down and refreshes on a lift past the threshold", () => {
    const scrolled = stepOverscroll(down, { type: "scroll", scrollTop: 400 }).state;
    expect(scrolled.travel).toBe(0);
    const bounced = stepOverscroll(scrolled, { type: "scroll", scrollTop: -80 }).state;
    expect(bounced).toEqual({ down: true, travel: 80 });
    expect(stepOverscroll(bounced, { type: "lift", scrollTop: -80 })).toEqual({
      state: NO_OVERSCROLL,
      release: "refresh",
    });
  });

  it("goes back without a refresh on a lift short of the threshold, or after the finger eased back", () => {
    const bounced = stepOverscroll(down, { type: "scroll", scrollTop: -40 }).state;
    expect(stepOverscroll(bounced, { type: "lift", scrollTop: -40 }).release).toBe("back");
    const deep = stepOverscroll(down, { type: "scroll", scrollTop: -90 }).state;
    expect(stepOverscroll(deep, { type: "lift", scrollTop: -20 }).release).toBe("back");
  });

  it("does nothing for a drag that never reached the top", () => {
    const scrolled = stepOverscroll(down, { type: "scroll", scrollTop: 120 }).state;
    expect(stepOverscroll(scrolled, { type: "lift", scrollTop: 120 }).release).toBeNull();
  });

  it("ignores a fling's bounce after the finger has lifted", () => {
    const lifted = stepOverscroll(down, { type: "lift", scrollTop: 300 }).state;
    expect(stepOverscroll(lifted, { type: "scroll", scrollTop: -100 }).state.travel).toBe(0);
    expect(stepOverscroll(NO_OVERSCROLL, { type: "scroll", scrollTop: -100 }).state).toBe(
      NO_OVERSCROLL,
    );
    expect(stepOverscroll(NO_OVERSCROLL, { type: "lift", scrollTop: -100 }).release).toBeNull();
  });

  it("closes a band that showed when the touch is cancelled, never refreshing", () => {
    const bounced = stepOverscroll(down, { type: "scroll", scrollTop: -90 }).state;
    expect(stepOverscroll(bounced, { type: "cancel" })).toEqual({
      state: NO_OVERSCROLL,
      release: "back",
    });
    expect(stepOverscroll(down, { type: "cancel" }).release).toBeNull();
  });
});
