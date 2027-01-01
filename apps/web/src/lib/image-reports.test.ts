// image-reports.test.ts: a household image that fails to load is reported once per reason, with the server's answer
// as the reason, and nothing for other images, offline, while reports are off (#2049), or for the household's Immich.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  imageFailureOf,
  isMediaAddress,
  reportImageFailure,
  resetImageReports,
} from "./image-reports";
import { reportError, reportsCollecting } from "./reports";

vi.mock("./reports", () => ({ reportError: vi.fn(), reportsCollecting: vi.fn(() => true) }));

const photo = "/api/v1/media/0193a7c2-6e0b-7000-8000-000000000001.thumb.webp";

/**
 * A server answering every address with one status.
 *
 * @param status - The status.
 * @param code - The problem's code; without one the answer has no body.
 * @returns The fake fetch.
 */
function answering(status: number, code?: string) {
  const body = code && JSON.stringify({ type: "about:blank", title: "Problem", status, code });
  return vi.fn(() => Promise.resolve(new Response(body ?? null, { status })));
}

/**
 * The messages reported so far.
 *
 * @returns Each report's message, in order.
 */
function reportedMessages(): string[] {
  return vi.mocked(reportError).mock.calls.map(([error]) => (error as Error).message);
}

beforeEach(() => {
  resetImageReports();
  vi.mocked(reportError).mockClear();
  vi.mocked(reportsCollecting).mockReturnValue(true);
});

describe("imageFailureOf", () => {
  it("TEL-2: words the server's answer", () => {
    expect(imageFailureOf(401)).toBe("refused");
    expect(imageFailureOf(403)).toBe("forbidden");
    expect(imageFailureOf(404)).toBe("missing");
    expect(imageFailureOf(502)).toBe("server error");
    expect(imageFailureOf(206)).toBe("unreadable");
    expect(imageFailureOf(416)).toBe("other");
    expect(imageFailureOf(502, "immich_bad_response")).toBe("unreadable");
    expect(imageFailureOf(502, "link_bad_response")).toBe("unreadable");
    expect(imageFailureOf(502, "immich_unreachable")).toBeNull();
    for (const code of ["link_unreachable", "link_refused", "link_paused"]) {
      expect(imageFailureOf(502, code)).toBeNull();
    }
    expect(imageFailureOf(404, "link_not_found")).toBeNull();
  });
});

describe("isMediaAddress", () => {
  it("TEL-2: takes Lantern's media, on the web and on the phone app's server, and nothing else", () => {
    expect(isMediaAddress(photo)).toBe(true);
    expect(isMediaAddress(`https://lantern.example.com${photo}?ticket=t`)).toBe(true);
    expect(isMediaAddress("blob:https://lantern.example.com/0193")).toBe(false);
    expect(isMediaAddress("/icons/app.png")).toBe(false);
  });
});

describe("reportImageFailure", () => {
  it("TEL-2: reports a refused photo once, however many fail for the same reason (#2049)", async () => {
    const fetcher = answering(401);
    await reportImageFailure(photo, fetcher);
    await reportImageFailure(photo, fetcher);
    expect(reportedMessages()).toEqual(["A household image failed to load: refused"]);
    expect(vi.mocked(reportError).mock.calls[0]?.[0]).toHaveProperty("name", "ImageLoadError");
    expect(fetcher).toHaveBeenCalledWith(
      photo,
      expect.objectContaining({ headers: { Range: "bytes=0-0" }, cache: "no-store" }),
    );
  });

  it("TEL-2: reports each new reason, and stops asking after five failures in a page load", async () => {
    await reportImageFailure(photo, answering(404));
    await reportImageFailure(photo, answering(500));
    const late = answering(403);
    for (let i = 0; i < 4; i += 1) await reportImageFailure(photo, late);
    expect(reportedMessages()).toEqual([
      "A household image failed to load: missing",
      "A household image failed to load: server error",
      "A household image failed to load: forbidden",
    ]);
    expect(late).toHaveBeenCalledTimes(3);
  });

  // Lantern can't mend the household's Immich, and must still hear of its own faults once Immich is back.
  it("TEL-2: reports nothing for an Immich that's down, and goes on reporting other failures after", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      for (let i = 0; i < 10; i += 1) {
        const down = answering(502, "immich_unreachable");
        await reportImageFailure(photo, down);
        await reportImageFailure(photo, down);
        // The second picture of the same outage asks nothing.
        expect(down).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(60_000);
      }
      await reportImageFailure(photo, answering(404, "immich_not_found"));
      expect(reportError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(60_000);
      // A proxy's own 502 has no code of Lantern's.
      await reportImageFailure(photo, answering(502));
      expect(reportedMessages()).toEqual(["A household image failed to load: server error"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("TEL-2: asks nothing while reports are off, for other images, or when the server can't be reached", async () => {
    vi.mocked(reportsCollecting).mockReturnValue(false);
    const off = answering(401);
    await reportImageFailure(photo, off);
    expect(off).not.toHaveBeenCalled();
    vi.mocked(reportsCollecting).mockReturnValue(true);
    const blob = answering(401);
    await reportImageFailure("blob:https://lantern.example.com/0193", blob);
    expect(blob).not.toHaveBeenCalled();
    await reportImageFailure(
      photo,
      vi.fn(() => Promise.reject(new TypeError("Load failed"))),
    );
    expect(reportError).not.toHaveBeenCalled();
  });
});
