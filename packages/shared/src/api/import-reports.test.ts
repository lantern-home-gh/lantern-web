// import-reports.test.ts: a recipe import report's parts as the server builds them and the browser asks for them: the
// link's site, a recipe's text cut to the intake's limits, and the request's shape.

import { describe, expect, it } from "vitest";
import {
  IMPORT_REPORT_LIMITS,
  importReportRequestSchema,
  importReportSite,
  reportText,
} from "./import-reports";

describe("importReportSite", () => {
  it("FB-5: names the caption sites by their hosts and subdomains, and every other link as web", () => {
    expect(importReportSite("https://www.tiktok.com/@cook/video/1")).toBe("tiktok");
    expect(importReportSite("https://vm.tiktok.com/ZMabc/")).toBe("tiktok");
    expect(importReportSite("https://www.instagram.com/share/BAX")).toBe("instagram");
    expect(importReportSite("https://m.facebook.com/reel/1")).toBe("facebook");
    expect(importReportSite("https://fb.watch/abc/")).toBe("facebook");
    expect(importReportSite("https://youtu.be/xyz")).toBe("youtube");
    // A host that only ends in a site's name isn't it.
    expect(importReportSite("https://notinstagram.com/p/1")).toBe("web");
    expect(importReportSite("not a link")).toBe("web");
  });
});

describe("reportText", () => {
  it("FB-5: keeps a recipe's text as it is when it fits", () => {
    expect(
      reportText({ title: "Toast", ingredientLines: ["Bread"], steps: ["Toast it."] }),
    ).toEqual({ title: "Toast", ingredientLines: ["Bread"], steps: ["Toast it."], cut: false });
  });

  it("FB-5: cuts lines and steps past their counts and lengths, and says so", () => {
    const L = IMPORT_REPORT_LIMITS;
    const text = reportText({
      title: "T".repeat(L.title + 5),
      ingredientLines: Array.from({ length: L.ingredientLines + 3 }, () =>
        "x".repeat(L.ingredientLine + 1),
      ),
      steps: Array.from({ length: L.steps + 1 }, () => "y".repeat(L.step + 9)),
    });
    expect(text.cut).toBe(true);
    expect(text.title).toHaveLength(L.title);
    expect(text.ingredientLines).toHaveLength(L.ingredientLines);
    expect(text.ingredientLines[0]).toHaveLength(L.ingredientLine);
    expect(text.steps).toHaveLength(L.steps);
    expect(text.steps[0]).toHaveLength(L.step);
  });
});

describe("importReportRequestSchema", () => {
  it("FB-5: takes a recipe and an optional note, and nothing else", () => {
    const recipeId = "01936f3e-0000-7000-8000-000000000001";
    expect(importReportRequestSchema.safeParse({ recipeId }).success).toBe(true);
    expect(importReportRequestSchema.parse({ recipeId, note: "  Salt went missing. " }).note).toBe(
      "Salt went missing.",
    );
    for (const body of [
      {},
      { recipeId: "not-an-id" },
      { recipeId, note: "z".repeat(IMPORT_REPORT_LIMITS.note + 1) },
      { recipeId, link: "https://example.org" },
    ]) {
      expect(importReportRequestSchema.safeParse(body).success).toBe(false);
    }
  });
});
