// connectivity.test.ts: when Lantern counts its server as reachable, for the offline badge and TanStack's online
// manager.

import { describe, expect, it } from "vitest";
import { serverReachable } from "./connectivity";

describe("serverReachable", () => {
  it("DSP-8: needs the browser online and the change stream not down", () => {
    expect(serverReachable(true, "open", false)).toBe(true);
    expect(serverReachable(true, "connecting", false)).toBe(true);
    expect(serverReachable(false, "open", false)).toBe(false);
    expect(serverReachable(true, "down", false)).toBe(false);
  });

  // #1407: the browser demo's server runs in the page, yet its writes queued as "Offline · N waiting" once the
  // browser went offline.
  it("ignores the browser's connection when the server is the page's own", () => {
    expect(serverReachable(false, "open", true)).toBe(true);
    expect(serverReachable(false, "down", true)).toBe(false);
  });
});
