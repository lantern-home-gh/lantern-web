// media-keeper.test.ts: what a display fetches ahead and when: one at a time and in order, never twice what can't be
// kept, nothing while stopped, longer waits while the server fails, and nothing more once everything was erased.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KeepResult, keepMedia } from "./kept-media";
import {
  DOWNLOAD_LIMIT_MS,
  FIRST_WAIT_MS,
  LONGEST_WAIT_MS,
  MAX_REFUSED,
  MediaKeeper,
} from "./media-keeper";

const still = (name: string) => `/api/v1/media/${name}.display.webp`;
const clip = (name: string) => `/api/v1/media/${name}.clip.mp4`;

/** A download the keeper has asked for, answered by the test. */
interface Asked {
  readonly address: string;
  readonly spare: readonly string[];
  readonly answer: (result: KeepResult) => Promise<void>;
}

let asked: Asked[];
let forgotten: boolean;
/** What the store was told to forget, each call's addresses. */
let dropped: (readonly string[])[];
let keeper: MediaKeeper;

// What was asked for so far, in order.
const addresses = () => asked.map((one) => one.address);
// Answers the last download asked for, and lets the keeper act on it.
const answer = (result: KeepResult) => {
  const last = asked.at(-1);
  if (last === undefined) throw new Error("Nothing was asked for.");
  return last.answer(result);
};

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  forgotten = true;
  dropped = [];
  // As keepMedia does: it ends with the test's answer, or as stopped once it's told to stop.
  const keep: typeof keepMedia = (address, options) =>
    new Promise((resolve) => {
      options?.signal?.addEventListener("abort", () => {
        resolve({ outcome: "stopped" });
      });
      const finish = async (result: KeepResult) => {
        resolve(result);
        await vi.advanceTimersByTimeAsync(0);
      };
      asked.push({ address, spare: options?.spare ?? [], answer: finish });
    });
  const forget = (gone: readonly string[]) => {
    dropped.push(gone);
    return Promise.resolve(forgotten);
  };
  keeper = new MediaKeeper({ keep, forget });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the keeper", () => {
  it("PHO-3: fetches one at a time, in order, and each once while it's wanted", async () => {
    keeper.want("screensaver", [still("a"), still("b"), clip("c")]);
    expect(asked).toEqual([]);
    keeper.start();
    expect(addresses()).toEqual([still("a")]);
    await answer({ outcome: "kept" });
    await answer({ outcome: "kept" });
    await answer({ outcome: "kept" });
    // The next photo's turn: what's kept isn't asked for again.
    keeper.want("screensaver", [still("b"), still("d"), clip("c")]);
    expect(addresses()).toEqual([still("a"), still("b"), clip("c"), still("d")]);
  });

  it("PHO-4: serves the open viewer first, then the screensaver, Home's card, and the next screensaver", async () => {
    keeper.want("next-screensaver", [still("n")]);
    keeper.want("home", [still("h")]);
    keeper.want("screensaver", [still("s")]);
    keeper.want("viewer", [still("v")]);
    keeper.start();
    for (let turn = 0; turn < 4; turn += 1) await answer({ outcome: "kept" });
    expect(addresses()).toEqual([still("v"), still("s"), still("h"), still("n")]);
  });

  it("keeps what's about to be shown from making room for the rest", () => {
    keeper.want("home", [still("h")]);
    keeper.want("screensaver", [still("a"), clip("c")], [still("drawn")]);
    keeper.start();
    expect([...(asked[0]?.spare ?? [])].sort()).toEqual(
      [still("a"), clip("c"), still("drawn"), still("h")].sort(),
    );
  });

  // A clip takes minutes: starting it again with each photo would mean it never arrived.
  it("carries on with a download that's still wanted, and stops a photo that isn't", async () => {
    keeper.want("next-screensaver", [clip("c")]);
    keeper.start();
    keeper.want("screensaver", [still("a"), clip("c")]);
    keeper.want("next-screensaver", []);
    await vi.advanceTimersByTimeAsync(0);
    expect(addresses()).toEqual([clip("c")]);
    await answer({ outcome: "kept" });
    keeper.want("screensaver", [still("b")], [still("a")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(addresses()).toEqual([clip("c"), still("a"), still("b")]);
  });

  // Stopped when its turn comes, a clip on a slow connection would be downloaded in part on every pass, for nothing.
  it("finishes a clip whose turn came first, while its slideshow plays, and stops it once that ends", async () => {
    keeper.want("next-screensaver", [still("a"), clip("c")]);
    keeper.start();
    await answer({ outcome: "kept" });
    keeper.want("screensaver", [still("b"), clip("c")], [still("a")]);
    keeper.want("next-screensaver", []);
    // On screen, and then between two passes, when the layers hold all that's left.
    keeper.want("screensaver", [still("d")], [still("c"), still("b")]);
    keeper.want("screensaver", [], [still("d")]);
    await vi.advanceTimersByTimeAsync(0);
    keeper.want("home", [still("h")], [still("i")]);
    expect(addresses()).toEqual([still("a"), clip("c")]);
    keeper.want("screensaver", []);
    await vi.advanceTimersByTimeAsync(0);
    expect(addresses()).toEqual([still("a"), clip("c"), still("h")]);
  });

  it("does nothing while stopped, and carries on where it was", async () => {
    keeper.want("home", [still("a"), still("b")]);
    keeper.start();
    keeper.stop();
    await vi.advanceTimersByTimeAsync(LONGEST_WAIT_MS);
    keeper.want("home", [still("b")]);
    expect(addresses()).toEqual([still("a")]);
    keeper.start();
    expect(addresses()).toEqual([still("a"), still("b")]);
  });
});

describe("failures", () => {
  it("waits longer after each failure in a row, up to a limit, and not at all once one works", async () => {
    keeper.want("home", [still("a")]);
    keeper.start();
    for (let minutes = 1; minutes < 30; minutes *= 2) {
      const wait = Math.min(minutes * FIRST_WAIT_MS, LONGEST_WAIT_MS);
      const before = asked.length;
      await answer({ outcome: "failed", status: 502 });
      await vi.advanceTimersByTimeAsync(wait - 1);
      expect(asked).toHaveLength(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(asked).toHaveLength(before + 1);
    }
    await answer({ outcome: "kept" });
    keeper.want("home", [still("b")]);
    await answer({ outcome: "failed" });
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(addresses().filter((address) => address === still("b"))).toHaveLength(2);
  });

  it("goes on to the others before trying one that failed again", async () => {
    keeper.want("home", [still("a"), still("b"), still("c")]);
    keeper.start();
    await answer({ outcome: "failed", status: 502 });
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    await answer({ outcome: "failed", status: 502 });
    await vi.advanceTimersByTimeAsync(2 * FIRST_WAIT_MS);
    await answer({ outcome: "kept" });
    await answer({ outcome: "kept" });
    expect(addresses()).toEqual([still("a"), still("b"), still("c"), still("a"), still("b")]);
  });

  // A clip over its share is only found out once all of it is here: asked for each pass, it would be 100 MB each time.
  it("never asks again for a clip without room, or a picture that's gone, and doesn't wait for them", async () => {
    keeper.want("screensaver", [clip("c"), still("gone"), still("a")]);
    keeper.start();
    await answer({ outcome: "no-room" });
    await answer({ outcome: "failed", status: 404 });
    await answer({ outcome: "kept" });
    keeper.want("screensaver", []);
    keeper.want("screensaver", [clip("c"), still("gone"), still("b")]);
    keeper.stop();
    keeper.start();
    expect(new Set(addresses())).toEqual(
      new Set([clip("c"), still("gone"), still("a"), still("b")]),
    );
    expect(addresses().filter((address) => address !== still("b"))).toHaveLength(3);
  });

  it("waits when a photo has no room: the disk is full, and the next won't fit either", async () => {
    keeper.want("screensaver", [still("a"), still("b")]);
    keeper.start();
    await answer({ outcome: "no-room" });
    expect(addresses()).toEqual([still("a")]);
    await vi.advanceTimersByTimeAsync(FIRST_WAIT_MS);
    expect(addresses()).toEqual([still("a"), still("b")]);
  });

  it("gives up on one that takes too long, and goes on", async () => {
    keeper.want("screensaver", [clip("slow"), still("a")]);
    keeper.start();
    await vi.advanceTimersByTimeAsync(DOWNLOAD_LIMIT_MS);
    expect(addresses()).toEqual([clip("slow"), still("a")]);
    await answer({ outcome: "kept" });
    expect(asked).toHaveLength(2);
  });

  it("forgets the oldest refusals past its limit, so the list never grows with the library", async () => {
    keeper.start();
    for (let index = 0; index <= MAX_REFUSED; index += 1) {
      keeper.want("screensaver", [clip(String(index))]);
      await answer({ outcome: "no-room" });
    }
    keeper.want("screensaver", [clip("0")]);
    expect(asked).toHaveLength(MAX_REFUSED + 2);
    await answer({ outcome: "no-room" });
    keeper.want("screensaver", [clip("2")]);
    expect(asked).toHaveLength(MAX_REFUSED + 2);
  });

  // Unpaired, the page erases the storage and stops its downloads; one started after that would put a picture back.
  it("SECURITY: fetches nothing more once everything was erased, until it's started again", async () => {
    keeper.want("home", [still("a"), still("b")]);
    keeper.start();
    await answer({ outcome: "stopped" });
    keeper.want("home", [still("b"), still("c")]);
    expect(addresses()).toEqual([still("a")]);
    keeper.start();
    expect(addresses()).toEqual([still("a"), still("b")]);
  });
});

describe("a picture that doesn't draw", () => {
  it("isn't fetched ahead again once its kept copy was dropped", async () => {
    await keeper.dropBroken(clip("c"));
    keeper.want("screensaver", [clip("c"), still("a")]);
    keeper.start();
    expect(addresses()).toEqual([still("a")]);
  });

  // Offline, a clip that isn't kept fails too, and is still worth fetching once the server is back.
  it("is fetched as usual when it had no kept copy", async () => {
    forgotten = false;
    await keeper.dropBroken(clip("c"));
    keeper.want("screensaver", [clip("c")]);
    keeper.start();
    expect(addresses()).toEqual([clip("c")]);
  });
});

describe("a photo that was hidden", () => {
  it("PHO-4: is dropped from the storage, every file of it, without stopping another download", async () => {
    keeper.want("home", [still("a")]);
    keeper.start();
    await keeper.drop([still("gone"), clip("gone")]);
    expect(dropped).toEqual([[still("gone"), clip("gone")]]);
    await answer({ outcome: "kept" });
    expect(addresses()).toEqual([still("a")]);
  });

  // A clip whose turn came carries on though nobody wants it any more, so nothing else would stop it.
  it("PHO-4: has its download stopped, and the next one started", async () => {
    keeper.want("screensaver", [clip("gone")]);
    keeper.start();
    keeper.want("screensaver", [still("a")], [still("b")]);
    expect(addresses()).toEqual([clip("gone")]);
    await keeper.drop([clip("gone")]);
    expect(addresses()).toEqual([clip("gone"), still("a")]);
  });

  // Stopped while it's being written, a download still ends as kept: dropped before that, the photo would be back.
  it("SECURITY: is dropped only once its download has ended, and isn't taken for kept", async () => {
    let finish: (result: KeepResult) => void = () => undefined;
    const order: string[] = [];
    const keep = vi.fn(
      () =>
        new Promise<KeepResult>((resolve) => {
          finish = (result) => {
            order.push("written");
            resolve(result);
          };
        }),
    );
    const late = new MediaKeeper({
      keep,
      forget: () => {
        order.push("forgotten");
        return Promise.resolve(true);
      },
    });
    late.want("home", [still("a")]);
    late.start();
    const gone = late.drop([still("a")]);
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual([]);
    finish({ outcome: "kept" });
    await gone;
    expect(order).toEqual(["written", "forgotten"]);
    // Still wanted, as by a card whose own list is older: asked for again, which the server refuses if it was hidden.
    late.want("home", [still("a")]);
    expect(keep).toHaveBeenCalledTimes(2);
  });
});
