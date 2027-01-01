// live.test.ts: pictures and clips read from Immich as they're shown: what gets through, what's refused, and that every
// call ends with Immich's answer closed and its place given back.

// The calls that close connections run against the fake served on 127.0.0.1, with the fetch of a self-hosted install and
// the guarded one of a hosted install, since each closes a connection its own way. Answers Immich itself would never
// give, as a proxy or a hostile server might, come from a fetch made for the test.

import { setTimeout as sleep } from "node:timers/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createGuardedFetch } from "../../net/guarded-fetch";
import { createImmichClient, type ImmichConnection } from "./client";
import { LiveGate, MAX_CLIP_BYTES, MAX_STILL_BYTES, type LiveClip, type LiveLimits } from "./live";
import {
  FAKE_CLIP,
  fakeImmich,
  serveFakeImmich,
  type FakeImmichState,
  type ServedFake,
} from "./test-support";

const CONNECTION: ImmichConnection = { address: "http://immich.local:2283", apiKey: "fake-key" };
const WEBP = new Uint8Array([...Buffer.from("RIFF\0\0\0\0WEBPVP8 ")]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

/** What a response's body may be. */
type Body = ConstructorParameters<typeof Response>[0];

const served: ServedFake[] = [];
afterEach(async () => {
  await Promise.all(served.splice(0).map((fake) => fake.close()));
});

/**
 * A fake served over HTTP with a photo and a clip, and a client for it.
 *
 * @param doFetch - The client's fetch.
 * @param limits - The gate's limits.
 * @param state - What the fake serves besides.
 * @returns The client and the fake's state.
 */
async function serve(
  doFetch: typeof fetch = fetch,
  limits: Partial<LiveLimits> = {},
  state: Partial<Omit<FakeImmichState, "requests">> = {},
) {
  const immich = fakeImmich({
    assets: [
      { id: "pic", albumIds: [], preview: JPEG, thumbnail: WEBP },
      { id: "clip", albumIds: [], type: "VIDEO" },
    ],
    ...state,
  });
  const fake = await serveFakeImmich(immich.handle);
  served.push(fake);
  const client = createImmichClient(
    { ...CONNECTION, address: fake.address },
    { fetch: doFetch, gate: new LiveGate(limits) },
  );
  return { client, state: immich.state };
}

/**
 * A client whose every request gets the same answer.
 *
 * @param answer - Makes the answer.
 * @returns The client.
 */
function answering(answer: (url: string) => Response) {
  return createImmichClient(CONNECTION, {
    fetch: (input) =>
      Promise.resolve(answer(input instanceof Request ? input.url : input.toString())),
    gate: new LiveGate(),
  });
}

/**
 * A body that counts how often it was cancelled, and never ends by itself.
 *
 * @param first - Its first bytes.
 * @returns The body and the count.
 */
function watched(first: Uint8Array = JPEG) {
  const count = { cancelled: 0 };
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(first);
    },
    cancel: () => {
      count.cancelled += 1;
    },
  });
  return { body, count };
}

/**
 * The code a call failed with.
 *
 * @param call - The call.
 * @returns Its error's code, or null when it didn't fail.
 */
async function codeOf(call: Promise<unknown>): Promise<unknown> {
  return call.then(
    () => null,
    (error: unknown) => (error as { code?: unknown }).code,
  );
}

/**
 * A clip's bytes, read to the end.
 *
 * @param clip - The clip.
 * @returns The bytes.
 */
async function bytesOf(clip: LiveClip): Promise<number[]> {
  if (clip.status === 416) throw new Error("No body.");
  return [...new Uint8Array(await new Response(clip.body).arrayBuffer())];
}

describe.each([
  ["a self-hosted install's fetch", fetch],
  ["a hosted install's guarded fetch", createGuardedFetch({ allowHosts: ["127.0.0.1"] })],
])("live pictures, with %s", (_, doFetch) => {
  it("PHO-2: reads Immich's preview and thumbnail, typed by their bytes", async () => {
    const { client, state } = await serve(doFetch);
    const preview = await client.openStill("pic", "preview");
    expect([[...preview.bytes], preview.contentType]).toEqual([[...JPEG], "image/jpeg"]);
    // The fake says every rendition is a JPEG.
    const thumbnail = await client.openStill("pic", "thumbnail");
    expect([[...thumbnail.bytes], thumbnail.contentType]).toEqual([[...WEBP], "image/webp"]);
    expect(state.requests).toMatchObject([
      { path: "/assets/pic/thumbnail?size=preview", keyed: true, encoding: "identity" },
      { path: "/assets/pic/thumbnail?size=thumbnail", keyed: true, encoding: "identity" },
    ]);
  });

  it("PHO-7: reads a clip whole, in each form of range, past its end, and where ranges are ignored", async () => {
    const { client, state } = await serve(doFetch);
    const all = [...FAKE_CLIP];
    const whole = await client.openClip("clip", null);
    expect(whole).toMatchObject({ status: 200, size: 24, contentType: "video/mp4" });
    expect(await bytesOf(whole)).toEqual(all);
    const ranges = [
      [{ start: 4, end: 7 }, 4, 7],
      [{ start: 0, end: 1 }, 0, 1],
      [{ start: 20, end: 99 }, 20, 23],
      [{ start: 8, end: null }, 8, 23],
      [{ last: 6 }, 18, 23],
      [{ last: 99 }, 0, 23],
    ] as const;
    for (const [range, start, end] of ranges) {
      const part = await client.openClip("clip", range);
      expect(part).toMatchObject({ status: 206, start, end, size: 24, contentType: "video/mp4" });
      expect(await bytesOf(part)).toEqual(all.slice(start, end + 1));
    }
    // Immich 3.3 answers this with a 404, and 2.0 with a 500.
    const past = { start: 24, end: null };
    expect(await client.openClip("clip", past)).toEqual({ status: 416, size: 24 });
    state.version = { major: 2, minor: 0, patch: 0 };
    expect(await client.openClip("clip", past)).toEqual({ status: 416, size: 24 });
    expect(state.requests.map((request) => request.range)).toEqual([
      null,
      "bytes=4-7",
      "bytes=0-1",
      "bytes=20-99",
      "bytes=8-",
      "bytes=-6",
      "bytes=-99",
      "bytes=24-",
      "bytes=24-",
    ]);
    // Node's fetch adds an identity of its own to a request with a range.
    for (const { encoding } of state.requests) expect(encoding).toMatch(/^identity(, identity)?$/);
    // A range that reads as none is never sent on.
    expect(await client.openClip("clip", { start: 9, end: 3 })).toMatchObject({ status: 200 });
    expect(state.requests.at(-1)?.range).toBeNull();
    state.ignoresRanges = true;
    const ignored = await client.openClip("clip", { start: 4, end: 7 });
    expect(ignored.status).toBe(200);
    expect(await bytesOf(ignored)).toEqual(all);
  });

  it("closes Immich's connection when the browser leaves, before the answer and during it", async () => {
    const { client, state } = await serve(doFetch, { stills: 1, clips: 1 });
    const leaving = async (body: boolean, open: (signal: AbortSignal) => Promise<unknown>) => {
      const { closed } = state;
      state.stall = { path: "/assets/", body };
      const browser = new AbortController();
      const gone = new Error("The browser left.");
      const call = expect(open(browser.signal)).rejects.toBe(gone);
      await vi.waitFor(() => {
        expect(state.requests.length).toBeGreaterThan(0);
      });
      // Long enough for the half body to arrive.
      await sleep(30);
      browser.abort(gone);
      await call;
      await vi.waitFor(() => {
        expect(state.closed).toBe(closed + 1);
      });
      state.requests.length = 0;
    };
    await leaving(false, (signal) => client.openStill("pic", "preview", signal));
    await leaving(true, (signal) => client.openStill("pic", "preview", signal));
    await leaving(false, (signal) => client.openClip("clip", null, signal));
    // The answer has begun, and its reader is waiting for the rest.
    await leaving(true, async (signal) => bytesOf(await client.openClip("clip", null, signal)));
    // The browser leaves while nothing is being read, as a paused player does, and its body still ends in an error.
    await leaving(true, async (signal) => {
      const clip = await client.openClip("clip", null, signal);
      await new Promise((resolve) => {
        signal.addEventListener("abort", resolve);
      });
      return bytesOf(clip);
    });
    // Each gave its place back, and none counted as Immich not answering.
    state.stall = null;
    expect((await client.openStill("pic", "preview")).contentType).toBe("image/jpeg");
    expect(await bytesOf(await client.openClip("clip", null))).toHaveLength(24);
  });

  it("closes Immich's connection when a clip's reader stops, or Immich stops sending", async () => {
    const { client, state } = await serve(doFetch, { stillMs: 50, bytesMs: 50, clips: 1 });
    state.stall = { path: "/assets/", body: true };
    const clip = await client.openClip("clip", null);
    if (clip.status !== 200) throw new Error("Expected the whole clip.");
    await clip.body.cancel();
    await vi.waitFor(() => {
      expect(state.closed).toBe(1);
    });
    expect(await codeOf(client.openStill("pic", "preview"))).toBe("immich_unreachable");
    await vi.waitFor(() => {
      expect(state.closed).toBe(2);
    });
    // An Immich that lost its power mid-clip says nothing more, and a wall display would wait for it for good. A player
    // that pauses isn't held to that time.
    const stuck = await client.openClip("clip", null);
    if (stuck.status !== 200) throw new Error("Expected the whole clip.");
    await sleep(80);
    const reader = stuck.body.getReader();
    expect((await reader.read()).value).toHaveLength(12);
    expect(await codeOf(reader.read())).toBe("immich_unreachable");
    await vi.waitFor(() => {
      expect(state.closed).toBe(3);
    });
    // It began to answer, so a slow picture doesn't hold back the next ones.
    state.stall = null;
    expect(await bytesOf(await client.openClip("clip", null))).toHaveLength(24);
  });

  it("gives up on an answer that never begins, and then fails the next calls at once for a while", async () => {
    const { client, state } = await serve(doFetch, { stills: 1, answerMs: 50, pauseMs: 150 });
    state.stall = { path: "/assets/", body: false };
    // The second waits for the first's place, and isn't asked for once the first has shown that Immich is down.
    const both = [client.openStill("pic", "preview"), client.openStill("pic", "thumbnail")];
    expect(await Promise.all(both.map(codeOf))).toEqual(both.map(() => "immich_unreachable"));
    await vi.waitFor(() => {
      expect(state.closed).toBe(1);
    });
    state.stall = null;
    expect(await codeOf(client.openStill("pic", "preview"))).toBe("immich_unreachable");
    expect(await codeOf(client.openClip("clip", null))).toBe("immich_unreachable");
    expect(state.requests).toHaveLength(1);
    await sleep(160);
    expect((await client.openStill("pic", "preview")).contentType).toBe("image/jpeg");
  });
});

describe("live pictures", () => {
  it("PHO-2: answers a photo Immich lost or hasn't made a preview of as not found, and a refused key as its own", async () => {
    const { client, state } = await serve(
      fetch,
      {},
      {
        assets: [{ id: "new", albumIds: [], hasPreview: false }],
      },
    );
    expect(await codeOf(client.openStill("new", "preview"))).toBe("immich_not_found");
    expect(await codeOf(client.openStill("gone", "thumbnail"))).toBe("immich_not_found");
    expect(await codeOf(client.openClip("gone", { start: 0, end: null }))).toBe("immich_not_found");
    state.lacks = ["asset.view"];
    expect(await codeOf(client.openStill("new", "preview"))).toBe("immich_unauthorized");
    expect(await codeOf(client.openClip("gone", null))).toBe("immich_unauthorized");
    state.lacks = [];
    state.fail = { path: "/assets/", status: 503 };
    expect(await codeOf(client.openStill("new", "preview"))).toBe("immich_unreachable");
    // A 503 is an answer, so the next call is made rather than failed at once.
    state.fail = null;
    expect(await codeOf(client.openStill("new", "preview"))).toBe("immich_not_found");
  });

  it("PHO-2: refuses a still that isn't a picture, whatever type it claims, or is too large, and closes it", async () => {
    const heic = new Uint8Array([0, 0, 0, 24, ...Buffer.from("ftypheic\0\0\0\0mif1heic")]);
    for (const body of ["<svg xmlns='http://www.w3.org/2000/svg'/>", "<html></html>", "", heic]) {
      const client = answering(
        () => new Response(body, { headers: { "content-type": "image/jpeg" } }),
      );
      expect(await codeOf(client.openStill("pic", "preview"))).toBe("immich_bad_response");
    }
    // Refused by its declared length, before its body is read.
    const signals: (AbortSignal | null | undefined)[] = [];
    const declared = createImmichClient(CONNECTION, {
      fetch: (_, init) => {
        signals.push(init?.signal);
        const headers = { "content-length": String(MAX_STILL_BYTES + 1) };
        return Promise.resolve(new Response(watched().body, { headers }));
      },
      gate: new LiveGate(),
    });
    expect(await codeOf(declared.openStill("pic", "preview"))).toBe("immich_bad_response");
    expect(signals.map((signal) => signal?.aborted)).toEqual([true]);
    // And by what arrives, when it declares nothing.
    const large = new Uint8Array(MAX_STILL_BYTES + 1);
    large.set(JPEG);
    const undeclared = answering(() => new Response(large));
    expect(await codeOf(undeclared.openStill("pic", "preview"))).toBe("immich_bad_response");
    const short = answering(() => new Response(JPEG, { headers: { "content-length": "9" } }));
    expect(await codeOf(short.openStill("pic", "preview"))).toBe("immich_unreachable");
  });

  it("PHO-7: refuses a clip that isn't an MP4 or the range asked for, or is too large", async () => {
    const clip = (headers: Record<string, string>, status = 200, body: Body = FAKE_CLIP) =>
      answering(
        () => new Response(body, { status, headers: { "content-type": "video/mp4", ...headers } }),
      );
    const part = (range: string, length = "4") =>
      clip({ "content-range": range, "content-length": length }, 206, FAKE_CLIP.slice(4, 8));
    const asked = { start: 4, end: 7 };
    expect((await part("bytes 4-7/24").openClip("clip", asked)).status).toBe(206);
    // A server may send less of a range than was asked for.
    expect(await part("bytes 4-7/24").openClip("clip", { start: 4, end: null })).toMatchObject({
      start: 4,
      end: 7,
    });
    // A proxy's own 416, which needn't give the length.
    expect(await clip({}, 416, null).openClip("clip", asked)).toEqual({ status: 416, size: null });
    const refused = [
      part("bytes 0-3/24").openClip("clip", asked),
      part("bytes 4-8/24", "5").openClip("clip", asked),
      part("bytes 4-7/24", "3").openClip("clip", asked),
      part("bytes 4-7/*").openClip("clip", asked),
      part("").openClip("clip", asked),
      part("bytes 7-4/24").openClip("clip", asked),
      part(`bytes 4-7/${String(MAX_CLIP_BYTES + 1)}`).openClip("clip", asked),
      // A piece nobody asked for.
      part("bytes 4-7/24").openClip("clip", null),
      clip({}, 416, null).openClip("clip", null),
      clip({}, 200, "<html></html>").openClip("clip", null),
      clip({ "content-type": "text/html" }).openClip("clip", null),
      clip({ "content-type": "multipart/byteranges; boundary=x" }, 206).openClip("clip", asked),
      clip({ "content-encoding": "gzip" }).openClip("clip", null),
      clip({ "content-length": String(MAX_CLIP_BYTES + 1) }).openClip("clip", null),
      clip({}, 204, null).openClip("clip", null),
    ];
    expect(await Promise.all(refused.map(codeOf))).toEqual(
      refused.map(() => "immich_bad_response"),
    );
  });

  // Ended normally, a clip cut short would look whole, and a browser or a display would keep it.
  it("PHO-7: ends a clip whose length isn't what was declared with an error", async () => {
    const declaring = (length: number) =>
      answering(
        () =>
          new Response(FAKE_CLIP, {
            headers: { "content-type": "video/mp4", "content-length": String(length) },
          }),
      );
    expect(await codeOf(declaring(30).openClip("clip", null).then(bytesOf))).toBe(
      "immich_unreachable",
    );
    expect(await codeOf(declaring(20).openClip("clip", null).then(bytesOf))).toBe(
      "immich_bad_response",
    );
  });

  it("closes the answers it doesn't read, and never follows a redirect to another host or back to HTTP", async () => {
    const asked: string[] = [];
    const bodies: ReturnType<typeof watched>["count"][] = [];
    const redirecting = (address: string, location: string) =>
      createImmichClient(
        { ...CONNECTION, address },
        {
          gate: new LiveGate(),
          fetch: (input) => {
            asked.push(new URL(input instanceof Request ? input.url : input.toString()).origin);
            const { body, count } = watched();
            bodies.push(count);
            return Promise.resolve(new Response(body, { status: 302, headers: { location } }));
          },
        },
      );
    for (const [address, location] of [
      ["http://immich.local", "http://elsewhere.example/picture"],
      ["http://immich.local", "http://immich.local.elsewhere.example/picture"],
      ["https://immich.local", "http://immich.local/picture"],
      ["http://immich.local", "http://["],
    ] as const) {
      const client = redirecting(address, location);
      asked.length = 0;
      expect(await codeOf(client.openStill("pic", "preview"))).toBe("immich_bad_response");
      expect(await codeOf(client.openClip("clip", null))).toBe("immich_bad_response");
      // One request each: the redirect itself was never followed, key and all.
      expect(asked).toEqual([address, address]);
    }
    // A proxy's move to HTTPS is followed, and one that leads back to itself stops after three.
    asked.length = 0;
    const secured = redirecting("http://immich.local", "https://immich.local/picture");
    expect(await codeOf(secured.openStill("pic", "preview"))).toBe("immich_bad_response");
    expect(asked.slice(0, 2)).toEqual(["http://immich.local", "https://immich.local"]);
    asked.length = 0;
    const loop = redirecting("http://immich.local", "/api/again");
    expect(await codeOf(loop.openStill("pic", "preview"))).toBe("immich_bad_response");
    expect(asked).toHaveLength(4);
    const refused = watched();
    const broken = answering(() => new Response(refused.body, { status: 500 }));
    expect(await codeOf(broken.openStill("pic", "preview"))).toBe("immich_unreachable");
    await vi.waitFor(() => {
      expect([...bodies, refused.count].every((count) => count.cancelled === 1)).toBe(true);
    });
  });

  it("reads only so many stills at once, the next as each ends, and lets a waiting one leave", async () => {
    const held: (() => void)[] = [];
    const client = createImmichClient(CONNECTION, {
      fetch: async () => {
        await new Promise<void>((resolve) => {
          held.push(resolve);
        });
        return new Response(JPEG);
      },
      gate: new LiveGate({ stills: 2, waitMs: 100 }),
    });
    const browser = new AbortController();
    const gone = new Error("The browser left.");
    const first = client.openStill("one", "preview");
    const second = client.openStill("two", "preview");
    const leaving = client.openStill("three", "preview", browser.signal);
    const third = client.openStill("four", "preview");
    await vi.waitFor(() => {
      expect(held).toHaveLength(2);
    });
    browser.abort(gone);
    await expect(leaving).rejects.toBe(gone);
    expect(held).toHaveLength(2);
    held.shift()?.();
    await first;
    await vi.waitFor(() => {
      expect(held).toHaveLength(2);
    });
    // One that waits too long fails, without counting as Immich not answering.
    expect(await codeOf(client.openStill("five", "preview"))).toBe("immich_unreachable");
    for (const answer of held) answer();
    await Promise.all([second, third]);
    const last = client.openStill("six", "preview");
    await vi.waitFor(() => {
      expect(held).toHaveLength(3);
    });
    held.at(-1)?.();
    expect((await last).contentType).toBe("image/jpeg");
  });

  it("shares the pause between the clients made for one server, and not with another server's", async () => {
    let requests = 0;
    const down: typeof fetch = () => {
      requests += 1;
      return Promise.reject(new TypeError("fetch failed"));
    };
    const client = (address: string) =>
      createImmichClient({ ...CONNECTION, address }, { fetch: down });
    expect(await codeOf(client("http://one.local").openStill("pic", "preview"))).toBe(
      "immich_unreachable",
    );
    expect(await codeOf(client("http://one.local/").openStill("pic", "preview"))).toBe(
      "immich_unreachable",
    );
    expect(requests).toBe(1);
    await codeOf(client("http://two.local").openStill("pic", "preview"));
    expect(requests).toBe(2);
  });
});
