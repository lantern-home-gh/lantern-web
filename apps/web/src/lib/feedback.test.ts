// feedback.test.ts: the address Report a bug opens: the form with the version and the surface, encoded, and nothing
// else; none when the install hides the form, and Lantern Home's for a server that names no form.

import { DEFAULT_FEEDBACK_URL, householdSchema } from "@app/shared";
import { describe, expect, it } from "vitest";
import { feedbackAddress } from "./feedback";

describe("feedbackAddress", () => {
  it("FB-4: adds the version and the surface, and nothing else", () => {
    const address = feedbackAddress("https://my.lanternhome.app/feedback", "1.0.0-beta.5", "app");
    expect(address).toBe("https://my.lanternhome.app/feedback?version=1.0.0-beta.5&surface=app");
    expect([...new URL(address ?? "").searchParams.keys()]).toEqual(["version", "surface"]);
  });

  it("names a wall display as its own surface", () => {
    expect(feedbackAddress("https://my.lanternhome.app/feedback", "1.0.0", "display")).toBe(
      "https://my.lanternhome.app/feedback?version=1.0.0&surface=display",
    );
  });

  // A branch build's version is `<branch>-<sha>`, and a branch name can hold what a query must encode.
  it("encodes the version", () => {
    const address = feedbackAddress("https://forms.example/report", "dev build&x=1 #2", "app");
    expect(new URL(address ?? "").searchParams.get("version")).toBe("dev build&x=1 #2");
    expect(new URL(address ?? "").searchParams.get("x")).toBeNull();
  });

  // An install's own form may carry its own query; ours replaces only version and surface, never doubling them.
  it("keeps the configured address's own query and replaces a version or surface in it", () => {
    expect(
      feedbackAddress("https://forms.example/report?lang=de&surface=site", "1.0.0", "app"),
    ).toBe("https://forms.example/report?lang=de&surface=app&version=1.0.0");
  });

  it("FB-4: is null when the install hides the form, so More shows no entry", () => {
    expect(feedbackAddress(null, "1.0.0", "app")).toBeNull();
    expect(feedbackAddress("", "1.0.0", "app")).toBeNull();
    expect(feedbackAddress("javascript:alert(1)", "1.0.0", "app")).toBeNull();
    expect(feedbackAddress("not a url", "1.0.0", "app")).toBeNull();
  });
});

// #1777: the phone app is often newer than its server, and a server from before FB-4 sends no address at all. It
// couldn't have hidden the form, so the app offers Lantern Home's, as that server's own default would have been.
describe("feedbackAddress for a server from before FB-4", () => {
  it("uses the Lantern Home form when the server sends no address, but never when it sends null", () => {
    expect(feedbackAddress(undefined, "1.0.0-beta.6", "app")).toBe(
      `${DEFAULT_FEEDBACK_URL}?version=1.0.0-beta.6&surface=app`,
    );
    expect(feedbackAddress(null, "1.0.0-beta.6", "app")).toBeNull();
  });

  it("reads a household from before FB-4 as no address, and one that hides it as null", () => {
    const household = {
      id: "0190f3a0-0000-7000-8000-000000000001",
      name: "Rivera",
      timezone: "Europe/London",
      locale: "en-GB",
      timeFormat: "h24",
      weekStart: 1,
      units: "metric",
      location: null,
      settings: {},
    };
    expect(householdSchema.parse(household).feedbackUrl).toBeUndefined();
    expect(householdSchema.parse({ ...household, feedbackUrl: null }).feedbackUrl).toBeNull();
  });
});
