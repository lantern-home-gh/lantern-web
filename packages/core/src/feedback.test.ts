// feedback.test.ts: APP_FEEDBACK_URL and APP_IMPORT_REPORTS_URL as the server reads them: Lantern Home's by default,
// off when empty, and only an http(s) address otherwise.

import { DEFAULT_FEEDBACK_URL, DEFAULT_IMPORT_REPORTS_URL } from "@app/shared";
import { describe, expect, it } from "vitest";
import { feedbackUrl, importReportsUrl } from "./feedback";

describe("feedbackUrl", () => {
  it("FB-4: is the Lantern Home form while unset", () => {
    expect(feedbackUrl(undefined)).toBe("https://my.lanternhome.app/feedback");
    expect(DEFAULT_FEEDBACK_URL).toBe("https://my.lanternhome.app/feedback");
  });

  // An install that wants no way to Lantern Home sets it empty, and More shows no Report a bug.
  it("FB-4: is null when set empty, which hides the entry", () => {
    expect(feedbackUrl("")).toBeNull();
    expect(feedbackUrl("  ")).toBeNull();
  });

  it("keeps an install's own http(s) form and drops anything else", () => {
    expect(feedbackUrl("https://help.example.org/report")).toBe("https://help.example.org/report");
    expect(feedbackUrl("http://lantern.lan:8080/feedback")).toBe(
      "http://lantern.lan:8080/feedback",
    );
    expect(feedbackUrl("javascript:alert(1)")).toBeNull();
    expect(feedbackUrl("not a url")).toBeNull();
  });
});

describe("importReportsUrl", () => {
  it("FB-5: is Lantern Home's intake while unset, off when empty, and an install's own http(s) intake otherwise", () => {
    expect(importReportsUrl(undefined)).toBe("https://my.lanternhome.app/api/import-reports");
    expect(DEFAULT_IMPORT_REPORTS_URL).toBe("https://my.lanternhome.app/api/import-reports");
    expect(importReportsUrl("")).toBeNull();
    expect(importReportsUrl(" ")).toBeNull();
    expect(importReportsUrl("http://127.0.0.1:4000/intake")).toBe("http://127.0.0.1:4000/intake");
    expect(importReportsUrl("ftp://example.org/intake")).toBeNull();
  });
});
