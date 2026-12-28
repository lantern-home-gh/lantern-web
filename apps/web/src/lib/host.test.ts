// host.test.ts: the mobile app's host: absent in a browser; given at once or as a promise; once installed, every
// API request goes to its server with its token; and its media ticket is renewed when the app comes back with it due.

import { apiEndpoint, nowInstant, setApiEndpoint } from "@app/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installHost, lanternHost, mediaTicketDue, waitForHost, type LanternHost } from "./host";

afterEach(() => {
  setApiEndpoint(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/**
 * A host whose token the test can change.
 *
 * @param token - Read on every request.
 * @param token.value - The token.
 * @returns The host.
 */
function hostWith(token: { value: string }): LanternHost {
  return {
    baseUrl: "https://lantern.example.com",
    token: () => token.value,
    refused: () => undefined,
    signOut: () => Promise.resolve(),
  };
}

describe("waitForHost", () => {
  it("is null in a browser", async () => {
    vi.stubGlobal("window", {});
    expect(await waitForHost()).toBeNull();
  });

  it("APP-6: takes a host given at once, or one that arrives as a promise, or none signed in", async () => {
    const host = hostWith({ value: "t" });
    vi.stubGlobal("window", { lanternHost: host });
    expect(await waitForHost()).toBe(host);
    vi.stubGlobal("window", { lanternHost: Promise.resolve(host) });
    expect(await waitForHost()).toBe(host);
    vi.stubGlobal("window", { lanternHost: Promise.resolve(null) });
    expect(await waitForHost()).toBeNull();
  });
});

describe("installHost", () => {
  it("APP-6: points the API at the host's server, asking it for the token on every request", () => {
    const token = { value: "lantern_app_first" };
    const host = hostWith(token);
    installHost(host);
    expect(lanternHost()).toBe(host);
    expect(apiEndpoint()?.baseUrl).toBe("https://lantern.example.com");
    token.value = "lantern_app_second";
    expect(apiEndpoint()?.token()).toBe("lantern_app_second");
  });
});

describe("mediaTicketDue", () => {
  const now = 1_000_000_000_000;
  const hour = 60 * 60 * 1000;

  it("APP-6: is due with no ticket, or one ending within the hour or already ended", () => {
    expect(mediaTicketDue(null, now)).toBe(true);
    expect(mediaTicketDue(now + hour, now)).toBe(true);
    expect(mediaTicketDue(now - 8 * hour, now)).toBe(true);
    expect(mediaTicketDue(now + hour + 1, now)).toBe(false);
    expect(mediaTicketDue(now + 23 * hour, now)).toBe(false);
  });
});

describe("keepMediaTicket", () => {
  /**
   * A fresh copy of the host and media modules, whose state is per page, with a server answering tickets ending at the
   * times given, in turn, and a page whose return the test can play.
   *
   * @param endings - Each answer's expiry, in milliseconds from now.
   * @returns The modules, the fetch, and the page's return.
   */
  async function app(endings: readonly number[]) {
    vi.resetModules();
    // Only the timers: a ticket's ending is read on the real clock, and timers that never fire are a sleeping phone.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const listeners = new Map<string, () => void>();
    const target = {
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
    };
    vi.stubGlobal("window", target);
    vi.stubGlobal("document", { ...target, visibilityState: "visible" });
    let asked = 0;
    const fetch = vi.fn(() => {
      const ending = endings[Math.min(asked, endings.length - 1)] ?? 0;
      asked += 1;
      const expiresAt = nowInstant().add({ milliseconds: ending }).toString();
      return Promise.resolve(Response.json({ ticket: `ticket-${String(asked)}`, expiresAt }));
    });
    vi.stubGlobal("fetch", fetch);
    const host = await import("./host");
    const media = await import("./media-src");
    host.installHost(hostWith({ value: "lantern_app_t" }));
    const comeBack = async () => {
      listeners.get("visibilitychange")?.();
      await vi.waitFor(() => {
        expect(fetch.mock.calls.length).toBeGreaterThan(0);
      });
    };
    return { host, media, fetch, comeBack };
  }

  it("APP-6: asks for a new ticket at once when the app comes back with its ticket due (#2047)", async () => {
    // The first ticket ends within the hour: its timer was due, but a suspended app never ran it.
    const { host, media, fetch, comeBack } = await app([30 * 60 * 1000, 24 * 60 * 60 * 1000]);
    await host.keepMediaTicket();
    expect(media.storedMediaTicket()).toBe("ticket-1");
    await comeBack();
    await vi.waitFor(() => {
      expect(media.storedMediaTicket()).toBe("ticket-2");
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("APP-6: leaves a ticket with hours left alone, and joins an ask under way rather than asking twice", async () => {
    const { host, media, fetch, comeBack } = await app([24 * 60 * 60 * 1000]);
    await Promise.all([host.keepMediaTicket(), host.keepMediaTicket()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    await comeBack();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(media.storedMediaTicket()).toBe("ticket-1");
  });
});
