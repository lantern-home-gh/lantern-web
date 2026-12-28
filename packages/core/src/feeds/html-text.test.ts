// html-text.test.ts: notes with HTML in them (as Google Calendar writes them) read as plain text, and plain notes are
// left exactly as they were.

import { describe, expect, it } from "vitest";
import { notesToText } from "./html-text";

describe("notesToText", () => {
  it("leaves plain notes alone, including ones with angle brackets that aren't tags", () => {
    expect(notesToText("Bring 2 < 3 snacks\nand a towel")).toBe("Bring 2 < 3 snacks\nand a towel");
  });

  it("keeps Google's line breaks and puts a link's address after its text", () => {
    expect(
      notesToText(
        'Weekly sync.<br><br>Join: <a href="https://meet.google.com/abc">meet.google.com/abc</a>',
      ),
    ).toBe("Weekly sync.\n\nJoin: meet.google.com/abc (https://meet.google.com/abc)");
  });

  it("shows a link whose text is its address once", () => {
    expect(notesToText('<a href="https://example.com">https://example.com</a>')).toBe(
      "https://example.com",
    );
  });

  it("drops formatting, turns list items and paragraphs into lines, and decodes entities", () => {
    expect(
      notesToText(
        "<p><b>Kit</b> &amp; snacks</p><ul><li>Shin pads</li><li>Water&nbsp;bottle</li></ul>",
      ),
    ).toBe("Kit & snacks\n- Shin pads\n- Water bottle");
    expect(notesToText("<i>Caf&#233; at 10 &#x2615;</i>")).toBe("Café at 10 ☕");
  });

  // Unclosed anchors made each one scan to the end of the text, so megabytes of them held the worker up (#1369).
  it("converts two megabytes of unclosed links quickly", () => {
    const crafted = '<a href="https://example.com">x'.repeat(70_000);
    const started = performance.now();
    const text = notesToText(crafted);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(text.length).toBeLessThanOrEqual(20_000);
  });
});
