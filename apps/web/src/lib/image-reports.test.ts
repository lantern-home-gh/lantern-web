// image-reports.test.ts: a household image that fails to load is reported once per reason, with the server's answer
// as the reason, and nothing is asked or reported for other images, offline, or while reports are off (#2049).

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
 * @returns The fake fetch.
 */
function answering(status: number) {
  return vi.fn(() => Promise.resolve(new Response(null, { status })));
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
