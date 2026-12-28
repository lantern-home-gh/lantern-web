// send.test.ts: the sender's pure parts: the User-Agent from families, Umami's items, the DSN, and Sentry's event.

import { reportSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import { reportLanguage } from "./outbox";
import { glitchtipTarget, sentryEvent, umamiItems, userAgentFor } from "./send";

const context = {
  version: "1.0.0",
  plan: "full",
  language: "en-GB",
  household: "0192f0e1-7c1a-7000-8000-000000000000",
  person: "a".repeat(64),
};

describe("the sender's parts", () => {
  it("TEL-3: makes a User-Agent from the families alone", () => {
    expect(userAgentFor("chrome", "windows")).toMatch(
      /^Mozilla\/5\.0 \(Windows NT 10\.0.*Chrome\//u,
    );
    expect(userAgentFor("safari", "ios")).toContain("iPhone");
    expect(userAgentFor("firefox", "linux")).toContain("Firefox/");
    expect(userAgentFor("other", "other")).toMatch(/^Mozilla\/5\.0/u);
  });

  it("TEL-3: identifies each person once, before their first report, with the id cut to 50", () => {
    const screen = reportSchema.parse({
      report: {
        kind: "screen",
        route: "/app",
        at: "2026-11-18T20:00:00Z",
        surface: "phone",
        browser: "chrome",
        os: "android",
      },
      context,
    });
    const items = umamiItems([screen, screen] as never, "site");
    expect(items.map((item) => item.type)).toEqual(["identify", "event", "event"]);
    expect(items[1]).toEqual({
      type: "event",
      payload: {
        website: "site",
        hostname: "phone",
        language: "en-GB",
        timestamp: 1_795_032_000,
        id: "a".repeat(50),
        url: "/app",
      },
    });
  });

  it("TEL-3: reads a Sentry DSN into GlitchTip's envelope endpoint", () => {
    expect(glitchtipTarget("https://key@reports.example.test/3")).toEqual({
      url: "https://reports.example.test/api/3/envelope/",
      key: "key",
    });
    expect(glitchtipTarget("https://key@reports.example.test/glitchtip/3")?.url).toBe(
      "https://reports.example.test/glitchtip/api/3/envelope/",
    );
    for (const dsn of [
      undefined,
      "",
      "https://reports.example.test/3",
      "not a dsn",
      "https://key@host/abc",
    ]) {
      expect(glitchtipTarget(dsn)).toBeNull();
    }
  });

  it("TEL-3: makes a server error's event outermost frame first, with no person and no IP", () => {
    const error = reportSchema.parse({
      report: {
        kind: "error",
        at: "2026-11-18T20:00:00Z",
        surface: "server",
        name: "Error",
        message: "boom",
        frames: [
          { file: "/inner.js", function: "inner", line: 1, column: 1 },
          { file: "/outer.js", function: "outer", line: 2, column: 2 },
        ],
        where: "send-push",
      },
      context: { ...context, person: null },
    });
    const event = sentryEvent(error as never);
    expect(event).toMatchObject({ platform: "node", transaction: "send-push", release: "1.0.0" });
    expect(event).not.toHaveProperty("user");
    const frames = (
      event.exception as { values: { stacktrace: { frames: { function: string }[] } }[] }
    ).values[0]?.stacktrace.frames;
    expect(frames?.map((frame) => frame.function)).toEqual(["outer", "inner"]);
  });

  it("TEL-2: names the household's language without a script or extension", () => {
    expect(reportLanguage("en-GB")).toBe("en-GB");
    expect(reportLanguage("zh-Hant-TW")).toBe("zh-TW");
    expect(reportLanguage("de")).toBe("de");
    expect(reportLanguage("not a locale!")).toBe("en");
  });
});
