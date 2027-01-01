// media-routes.test.ts: which of the service worker's rules answers a request for a photo or a clip, and what a
// display's rules hand to its store.

import type { SerwistPluginCallbackParam } from "serwist";
import { describe, expect, it, vi } from "vitest";
import { markShown, mediaEpoch, storeMedia } from "./kept-media";
import { keepShownMedia, mediaRuleFor, type MediaRequest } from "./media-routes";

// The store itself is tested in kept-media.test.ts.
vi.mock("./kept-media", async (original) => ({
  ...(await original<typeof import("./kept-media")>()),
  markShown: vi.fn(() => Promise.resolve()),
  mediaEpoch: vi.fn(() => Promise.resolve(0)),
  storeMedia: vi.fn(() => Promise.resolve("kept")),
}));

const ORIGIN = "https://lantern.test";

// A request for media from a page, as the browser makes it.
function asked(path: string, page: string, over: Partial<MediaRequest> = {}): MediaRequest {
  return { method: "GET", url: ORIGIN + path, cache: "default", referrer: ORIGIN + page, ...over };
}

const STILL = "/api/v1/media/a.display.webp";
const CLIP = "/api/v1/media/a.clip.mp4";

describe("mediaRuleFor", () => {
  it("DSP-8: gives a display its own rules, clips included", () => {
    expect(mediaRuleFor(asked(STILL, "/display"))).toBe("display-still");
    expect(mediaRuleFor(asked(STILL, "/display/photos?album=x"))).toBe("display-still");
    expect(mediaRuleFor(asked(CLIP, "/display/calendar"))).toBe("display-clip");
  });

  it("keeps the app's rule as it was, without clips, and uses it when the page isn't known", () => {
    expect(mediaRuleFor(asked(STILL, "/app/photos"))).toBe("app-still");
    expect(mediaRuleFor(asked(CLIP, "/app/photos"))).toBeNull();
    expect(mediaRuleFor(asked(STILL, "/app/displays"))).toBe("app-still");
    expect(mediaRuleFor(asked(STILL, "/displays"))).toBe("app-still");
    for (const referrer of ["", "about:client"]) {
      expect(mediaRuleFor(asked(STILL, "", { referrer }))).toBe("app-still");
      expect(mediaRuleFor(asked(CLIP, "", { referrer }))).toBeNull();
    }
  });

  // Fetching ahead stores its own copy, and a failed image's report has to hear from the server, not a kept copy.
  it("leaves no-store requests, other methods, and other addresses to the browser", () => {
    expect(mediaRuleFor(asked(STILL, "/display", { cache: "no-store" }))).toBeNull();
    expect(mediaRuleFor(asked(STILL, "/app", { cache: "no-store" }))).toBeNull();
    expect(mediaRuleFor(asked(STILL, "/display", { method: "HEAD" }))).toBeNull();
    expect(mediaRuleFor(asked("/api/v1/photos", "/display"))).toBeNull();
  });
});

/** What Serwist passes to one of a plugin's steps; the tests give only the parts used. */
type Param<Step extends keyof SerwistPluginCallbackParam> = SerwistPluginCallbackParam[Step];

describe("keepShownMedia", () => {
  const request = new Request(ORIGIN + STILL);
  const plugin = keepShownMedia();

  // Read after the answer instead, the count would already include the erasure, and the last pairing's photo would stay.
  it("SECURITY: stores a picture under the count of erasures from before it was asked for", async () => {
    vi.mocked(mediaEpoch).mockResolvedValueOnce(4);
    const response = new Response("picture");
    // Serwist hands the same state to each step of one request.
    const state = {};
    const { requestWillFetch, cacheWillUpdate } = plugin;
    await requestWillFetch?.({ request, state } as unknown as Param<"requestWillFetch">);
    vi.mocked(mediaEpoch).mockResolvedValue(5);
    const step = { request, response, state } as unknown as Param<"cacheWillUpdate">;
    const stored: unknown = await cacheWillUpdate?.(step);
    expect(storeMedia).toHaveBeenCalledWith(request.url, response, 4);
    // Serwist then writes nothing itself, which the ledger wouldn't count.
    expect(stored).toBeNull();
  });

  it("notes a kept picture as shown, keeping the worker up to write it, and nothing for one that isn't kept", async () => {
    const waitUntil = vi.fn();
    const used = async (cachedResponse: Response | undefined): Promise<unknown> => {
      const step = { request, cachedResponse, event: { waitUntil } };
      const answer: unknown = await plugin.cachedResponseWillBeUsed?.(
        step as unknown as Param<"cachedResponseWillBeUsed">,
      );
      return answer;
    };
    await expect(used(undefined)).resolves.toBeUndefined();
    expect(markShown).not.toHaveBeenCalled();
    const kept = new Response("picture");
    await expect(used(kept)).resolves.toBe(kept);
    expect(markShown).toHaveBeenCalledWith([request.url]);
    expect(waitUntil).toHaveBeenCalledOnce();
  });
});
