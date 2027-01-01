// slideshow.test.ts: the screensaver's playlist and its steps: passes without repeats, the date order, photos joining
// and leaving, what's loaded and fetched ahead, photos that fail to load, as offline, and how long a clip keeps the screen.

import { Temporal, type Photo } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  aheadOf,
  CLIP_GRACE_MS,
  isDrawnFrom,
  KEEP_AHEAD,
  LOAD_AHEAD,
  passOf,
  playsAsClip,
  slideTimeOf,
  slidesOf,
  startSlideshow,
  stepSlideshow,
  type Random,
  type Slideshow,
  type SlideshowContext,
  type SlideshowEvent,
} from "./slideshow";

/**
 * A seeded random (mulberry32), so a shuffle is the same on every run.
 *
 * @param seed - The seed.
 * @returns The random.
 */
function seeded(seed: number): Random {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A ready photo from Immich.
 *
 * @param id - Its id.
 * @param taken - The day of March 2024 it was taken, or null for none.
 * @param added - The day of April 2024 it was added.
 * @returns The photo.
 */
function photo(id: string, taken: number | null, added = 1): Photo {
  const day = (month: number, date: number) =>
    Temporal.Instant.from(`2024-0${String(month)}-${String(date).padStart(2, "0")}T12:00:00Z`);
  return {
    id,
    status: "ready",
    error: null,
    source: "immich",
    caption: null,
    takenAt: taken === null ? null : day(3, taken),
    createdAt: day(4, added),
    width: 1600,
    height: 1200,
    displayUrl: `/api/v1/media/${id}`,
    thumbUrl: `/api/v1/media/${id}`,
    kind: "image",
    clipUrl: null,
    durationMs: null,
    hidden: false,
  };
}

const FIVE = ["a", "b", "c", "d", "e"].map((id, index) => photo(id, index + 1));

/** How a test plays a slideshow. */
interface PlayOptions {
  /** Whether an image loads; every one does unless this says otherwise. */
  readonly loads?: (id: string) => boolean;
  /** A change to the photos after a tick. */
  readonly change?: (tick: number, context: SlideshowContext) => SlideshowContext;
}

/**
 * Plays a slideshow as a screen would: every slide's image loads (or fails, when `loads` says so), then the photo on
 * screen has its time, and its crossfade ends.
 *
 * @param context - The photos, order, and randomness; `change` can swap it between ticks.
 * @param ticks - How many photos' times to play.
 * @param options - Which images load, and a change to the photos after a tick.
 * @returns The photos in the order they took over the screen, the first included (a photo taking over from itself
 * would show as a repeat), the images asked for each tick, and the slideshow at the end.
 */
function play(
  context: SlideshowContext,
  ticks: number,
  options: PlayOptions = {},
): { shown: string[]; requested: string[][]; show: Slideshow } {
  const loads = options.loads ?? (() => true);
  let now = context;
  let show = startSlideshow(now);
  const shown: string[] = show.current === null ? [] : [show.current];
  const requested: string[][] = [];
  const step = (event: SlideshowEvent) => {
    const before = show.shown;
    show = stepSlideshow(show, event, now);
    if (show.current !== null && show.shown !== before) shown.push(show.current);
  };
  for (let tick = 0; tick < ticks; tick += 1) {
    const asked: string[] = [];
    const answered = new Set<string>();
    for (let guard = 0; guard < 20; guard += 1) {
      const waiting = slidesOf(show).find((slide) => !answered.has(slide.id));
      if (waiting === undefined) break;
      answered.add(waiting.id);
      if (!show.loaded.has(waiting.id)) asked.push(waiting.id);
      step({ type: loads(waiting.id) ? "loaded" : "failed", id: waiting.id });
    }
    requested.push(asked);
    step({ type: "tick" });
    step({ type: "faded" });
    now = options.change?.(tick, now) ?? now;
  }
  return { shown, requested, show };
}

/**
 * Whether any photo follows itself.
 *
 * @param shown - The photos in the order they took over the screen.
 * @returns Whether one shows twice in a row.
 */
function repeats(shown: readonly string[]): boolean {
  return shown.some((id, index) => index > 0 && id === shown[index - 1]);
}

describe("passOf", () => {
  it("PHO-3: by date is oldest first, by when a photo was taken or else when it was added", () => {
    const photos = [photo("late", 20), photo("none", null, 2), photo("early", 2), photo("mid", 9)];
    expect(passOf(photos, "date", Math.random)).toEqual(["early", "mid", "late", "none"]);
  });

  it("PHO-3: a shuffled pass has every photo once, and doesn't start with the one before it", () => {
    const random = seeded(7);
    for (let round = 0; round < 50; round += 1) {
      const pass = passOf(FIVE, "shuffle", random, "c");
      expect([...pass].sort()).toEqual(["a", "b", "c", "d", "e"]);
      expect(pass[0]).not.toBe("c");
    }
  });
});

describe("the slideshow", () => {
  it("PHO-3: shuffled, every photo shows once before any shows again, and none twice in a row", () => {
    const { shown } = play({ photos: FIVE, order: "shuffle", random: seeded(42) }, 19);
    expect(shown).toHaveLength(20);
    for (let pass = 0; pass < 4; pass += 1) {
      expect(shown.slice(pass * 5, pass * 5 + 5).sort()).toEqual(["a", "b", "c", "d", "e"]);
    }
    expect(repeats(shown)).toBe(false);
  });

  it("PHO-3: by date, the oldest to the newest, then from the oldest again", () => {
    const { shown } = play({ photos: FIVE, order: "date", random: Math.random }, 6);
    expect(shown).toEqual(["a", "b", "c", "d", "e", "a", "b"]);
  });

  it("PHO-3: a photo added during a pass joins the next one", () => {
    const four = FIVE.slice(0, 4);
    const { shown } = play({ photos: four, order: "date", random: Math.random }, 8, {
      change: (tick, context) => (tick === 0 ? { ...context, photos: FIVE } : context),
    });
    expect(shown).toEqual(["a", "b", "c", "d", "a", "b", "c", "d", "e"]);
  });

  it("PHO-3: a photo deleted or hidden since leaves the queue", () => {
    const { shown } = play({ photos: FIVE, order: "date", random: Math.random }, 6, {
      change: (tick, context) =>
        tick === 0 ? { ...context, photos: FIVE.filter((one) => one.id !== "d") } : context,
    });
    expect(shown).toEqual(["a", "b", "c", "e", "a", "b", "c"]);
  });

  it("PHO-3: at most two photos load ahead, and the next takes over only once its image has loaded", () => {
    const context: SlideshowContext = { photos: FIVE, order: "date", random: Math.random };
    let show: Slideshow = startSlideshow(context);
    expect(slidesOf(show)).toEqual([
      { id: "a", role: "current" },
      { id: "b", role: "ahead" },
      { id: "c", role: "ahead" },
    ]);
    show = stepSlideshow(show, { type: "loaded", id: "a" }, context);
    // Its time is up before the next has loaded: it waits for it.
    show = stepSlideshow(show, { type: "tick" }, context);
    expect(show.current).toBe("a");
    expect(show.waiting).toBe(true);
    show = stepSlideshow(show, { type: "loaded", id: "b" }, context);
    // The crossfade: the next fades in over the one leaving, and one more photo starts to load.
    expect(slidesOf(show)).toEqual([
      { id: "a", role: "leaving" },
      { id: "b", role: "current" },
      { id: "c", role: "ahead" },
      { id: "d", role: "ahead" },
    ]);
    show = stepSlideshow(show, { type: "faded" }, context);
    expect(slidesOf(show).map((slide) => slide.id)).toEqual(["b", "c", "d"]);
    expect(LOAD_AHEAD).toBe(2);
  });

  it("PHO-3: offline, it shows only the photos whose images load, asking for two new ones at most each time", () => {
    const cached = new Set(["b", "d"]);
    const { shown, requested } = play({ photos: FIVE, order: "date", random: Math.random }, 6, {
      loads: (id) => cached.has(id),
    });
    // The first photo never loads, so the first that does takes over at once.
    expect(shown).toEqual(["a", "b", "d", "b", "d", "b", "d"]);
    // After the start's three and the first take-over, no more than two new images each photo's time.
    for (const asked of requested.slice(1)) expect(asked.length).toBeLessThanOrEqual(LOAD_AHEAD);
  });

  // A pass may start with the photo two before it; with the one between failing, as offline, that photo followed
  // itself, and its pan jumped to the next drift.
  it("PHO-3: shuffled, with images failing, no photo takes over from itself", () => {
    const six = [...FIVE, photo("f", 6)];
    const cached = new Set(["a", "c", "e"]);
    for (let seed = 1; seed <= 20; seed += 1) {
      const { shown } = play({ photos: six, order: "shuffle", random: seeded(seed) }, 40, {
        loads: (id) => cached.has(id),
      });
      expect(repeats(shown)).toBe(false);
      for (const id of shown.slice(1)) expect(cached.has(id)).toBe(true);
    }
  });

  it("PHO-3: with only the photo on screen loading, it stays, its pan undisturbed", () => {
    const two = [photo("a", 1), photo("b", 2)];
    for (let seed = 1; seed <= 10; seed += 1) {
      const { shown, show } = play({ photos: two, order: "shuffle", random: seeded(seed) }, 10, {
        loads: (id) => id === "a",
      });
      // "b" may come first and never load; "a" takes over once, and then stays.
      expect(shown.filter((id) => id === "a")).toEqual(["a"]);
      expect(show.current).toBe("a");
      expect(show.shown).toBe(shown.length - 1);
    }
  });

  it("PHO-3: with no image loading, it asks for at most two each time, never the one on screen again", () => {
    const { shown, requested } = play({ photos: FIVE, order: "date", random: Math.random }, 8, {
      loads: () => false,
    });
    expect(shown).toEqual(["a"]);
    expect(requested[0]).toEqual(["a", "b", "c"]);
    for (const asked of requested.slice(1)) {
      expect(asked.length).toBeLessThanOrEqual(LOAD_AHEAD);
      expect(asked).not.toContain("a");
    }
  });

  it("PHO-3: a lone photo stays on screen", () => {
    const context: SlideshowContext = {
      photos: [photo("only", 1)],
      order: "shuffle",
      random: Math.random,
    };
    const { shown } = play(context, 3);
    expect(shown).toEqual(["only"]);
    expect(slidesOf(startSlideshow(context))).toEqual([{ id: "only", role: "current" }]);
  });
});

describe("clips", () => {
  const clip: Photo = {
    ...photo("clip", 5),
    kind: "video",
    clipUrl: "/api/v1/media/clip.clip.mp4",
    durationMs: 20_000,
  };

  it("PHO-7: plays a ready clip only while clips play", () => {
    expect(playsAsClip(clip, true)).toBe(true);
    expect(playsAsClip(clip, false)).toBe(false);
    expect(playsAsClip(photo("still", 5), true)).toBe(false);
    // A failed video has no clip, and an unmeasured one no length to wait for.
    expect(playsAsClip({ ...clip, clipUrl: null }, true)).toBe(false);
    expect(playsAsClip({ ...clip, durationMs: null }, true)).toBe(false);
    expect(playsAsClip(undefined, true)).toBe(false);
  });

  // A 20-second clip under the screensaver's 12 seconds would be cut off two thirds of the way through.
  it("PHO-7: gives a clip its own length and a grace, and a still, a poster, or a failed clip the usual time", () => {
    expect(slideTimeOf(clip, 12_000, true)).toBe(20_000 + CLIP_GRACE_MS);
    expect(slideTimeOf({ ...clip, durationMs: 4_000 }, 12_000, true)).toBe(4_000 + CLIP_GRACE_MS);
    expect(slideTimeOf(clip, 12_000, false)).toBe(12_000);
    expect(slideTimeOf(clip, 12_000, true, true)).toBe(12_000);
    expect(slideTimeOf(photo("still", 5), 12_000, true)).toBe(12_000);
    expect(slideTimeOf(undefined, 12_000, true)).toBe(12_000);
  });
});

describe("what's fetched ahead", () => {
  const clip = (id: string): Photo => ({
    ...photo(id, 1),
    kind: "video",
    clipUrl: `/api/v1/media/${id}.mp4`,
    durationMs: 5_000,
  });
  const library = [...FIVE, photo("f", 6), photo("g", 7), clip("x"), clip("y")];
  const byId = new Map(library.map((one) => [one.id, one]));
  const names = (addresses: readonly string[]) =>
    addresses.map((address) => address.replace("/api/v1/media/", ""));

  it("PHO-3: is the next five photos in order, then the next clip with its poster, however far off", () => {
    const ids = ["c", "a", "b", "e", "d", "f", "g", "y", "x"];
    expect(names(aheadOf(ids, byId, KEEP_AHEAD, true))).toEqual([
      ...["c", "a", "b", "e", "d"],
      ...["y", "y.mp4"],
    ]);
  });

  it("PHO-7: has a clip's poster alone while clips don't play", () => {
    expect(names(aheadOf(["x", "a", "y"], byId, KEEP_AHEAD, false))).toEqual(["x", "a", "y"]);
  });

  it("is what there is near a pass's end, each address once, passing over photos that are gone", () => {
    expect(names(aheadOf(["x", "gone", "a", "x"], byId, KEEP_AHEAD, true))).toEqual([
      "x",
      "a",
      "x.mp4",
    ]);
    expect(aheadOf([], byId, KEEP_AHEAD, true)).toEqual([]);
  });
});

describe("a playlist drawn up earlier", () => {
  it("PHO-3: holds for the same photos, and not once one was added or hidden", () => {
    for (const photos of [FIVE, FIVE.slice(0, 2), FIVE.slice(0, 1)]) {
      const show = startSlideshow({ photos, order: "shuffle", random: seeded(3) });
      expect(isDrawnFrom(show, photos)).toBe(true);
      expect(isDrawnFrom(show, [...photos].reverse())).toBe(true);
      expect(isDrawnFrom(show, photos.slice(1))).toBe(false);
      expect(isDrawnFrom(show, [...photos, photo("new", 9)])).toBe(false);
      expect(isDrawnFrom(show, [...photos.slice(1), photo("new", 9)])).toBe(false);
    }
  });
});
