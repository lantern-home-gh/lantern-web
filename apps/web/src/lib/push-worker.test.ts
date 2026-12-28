// push-worker.test.ts: the service worker's push handling: a payload's notification, a payload it can't read, a path
// that would leave Lantern, and which open tab a tap takes over.

import { describe, expect, it } from "vitest";
import { notificationFor, tabFor } from "./push-worker";

describe("notificationFor", () => {
  it("shows the payload's words, tag, and path", () => {
    expect(
      notificationFor(
        JSON.stringify({
          title: "Reminder",
          body: "Swimming at 4:30",
          path: "/app/calendar",
          tag: "e1",
        }),
      ),
    ).toEqual({ title: "Reminder", body: "Swimming at 4:30", tag: "e1", path: "/app/calendar" });
  });

  // A push must show a notification, so one Lantern can't read still shows, rather than the browser's own warning.
  it("falls back to Lantern's name and Home for a payload it can't read", () => {
    for (const text of [null, "", "not json", "42", JSON.stringify({ title: 3 })]) {
      expect(notificationFor(text)).toMatchObject({ title: "Lantern", path: "/app" });
    }
  });

  // SECURITY: a tap opens the payload's path, so a path to another site must never be followed.
  it("opens Home instead of a path that isn't Lantern's own", () => {
    for (const path of ["//evil.example.org/app", "https://evil.example.org", "app"]) {
      expect(notificationFor(JSON.stringify({ title: "x", path })).path).toBe("/app");
    }
  });
});

describe("tabFor", () => {
  const origin = "https://lantern.example.org";
  const tabs = [
    { url: "https://lantern.example.org/display/calendar" },
    { url: "https://lantern.example.org/app/lists" },
    { url: "https://lantern.example.org/app/chores" },
  ];

  it("takes over the first tab on the same surface", () => {
    expect(tabFor(tabs, "/app/rewards", origin)).toBe(tabs[1]);
    expect(tabFor(tabs, "/display", origin)).toBe(tabs[0]);
  });

  it("finds none on another surface or origin, so a new tab opens", () => {
    expect(tabFor(tabs.slice(0, 1), "/app/rewards", origin)).toBeUndefined();
    expect(tabFor([{ url: "https://other.example.org/app" }], "/app", origin)).toBeUndefined();
  });
});
