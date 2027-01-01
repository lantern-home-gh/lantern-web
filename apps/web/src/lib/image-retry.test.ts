// image-retry.test.ts: images that failed ask again once each time something happened, never by themselves, and at most
// once a minute however much happens.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RETRY_GAP_MS, retryFailedImages, waitForRetry } from "./image-retry";

const stops: (() => void)[] = [];

// An image that fails however often it's asked for, counting the times.
function brokenImage() {
  const ask = vi.fn();
  stops.push(waitForRetry(ask));
  return ask;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  // Lets the gap of this test's last round end before the next.
  vi.advanceTimersByTime(2 * RETRY_GAP_MS);
  vi.useRealTimers();
});

describe("failed images", () => {
  it("PHO-4: ask again once when something happened, and not again by themselves", () => {
    const first = brokenImage();
    const second = brokenImage();
    vi.advanceTimersByTime(10 * RETRY_GAP_MS);
    expect(first).not.toHaveBeenCalled();
    retryFailedImages();
    vi.advanceTimersByTime(10 * RETRY_GAP_MS);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    retryFailedImages();
    expect(first).toHaveBeenCalledTimes(2);
  });

  // An Immich sync announces each photo it adds: an image that's gone for good would be asked for with every one.
  it("ask once more after a burst of notices, rather than with each", () => {
    const ask = brokenImage();
    for (let notice = 0; notice < 50; notice += 1) {
      retryFailedImages();
      vi.advanceTimersByTime(1_000);
    }
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10 * RETRY_GAP_MS);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("are left alone once they've loaded or left the screen", () => {
    const ask = vi.fn();
    waitForRetry(ask)();
    retryFailedImages();
    expect(ask).not.toHaveBeenCalled();
  });

  // The stream's first hello comes as the page loads, before anything has failed.
  it("don't wait for a round that had nothing to ask for", () => {
    retryFailedImages();
    const ask = brokenImage();
    retryFailedImages();
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
