// feeds.test.ts: telling which provider serves a calendar link, from the forms households paste.

import { describe, expect, it } from "vitest";
import { feedProviderOf } from "./feeds";

describe("feedProviderOf", () => {
  it("recognises each provider's links, with or without a scheme, and their bare hosts", () => {
    expect(
      feedProviderOf(
        "https://calendar.google.com/calendar/ical/ada%40gmail.com/private-0123456789abcdef/basic.ics",
      ),
    ).toBe("google");
    expect(feedProviderOf("webcal://p47-caldav.icloud.com/published/2/MTIz")).toBe("icloud");
    expect(feedProviderOf("p47-caldav.icloud.com")).toBe("icloud");
    expect(feedProviderOf("calendars.icloud.com/holidays/us_en.ics")).toBe("icloud");
    expect(feedProviderOf("https://calendar.proton.me/api/calendar/v1/url/abc/calendar.ics")).toBe(
      "proton",
    );
  });

  it("calls anything else, including look-alike hosts and text that isn't a link, other", () => {
    expect(feedProviderOf("https://school.example.org/term.ics")).toBe("other");
    expect(feedProviderOf("https://google.com.evil.example/feed.ics")).toBe("other");
    expect(feedProviderOf("https://notgoogle.com/feed.ics")).toBe("other");
    expect(feedProviderOf("")).toBe("other");
    expect(feedProviderOf("not a link at all")).toBe("other");
  });
});
