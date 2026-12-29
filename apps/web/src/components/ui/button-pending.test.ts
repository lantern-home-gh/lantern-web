// button-pending.test.ts: every button that waits for the server says so with `pending`, which shows the spinner,
// rather than only turning unavailable: read from the source, since no screen renders without a DOM here.

import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../..");

/**
 * The opening tags of the buttons in a file: from `<Button` to the `>` that closes it, past the braces between.
 *
 * @param source - The file's text.
 * @returns Each tag's text.
 */
function buttonTags(source: string): string[] {
  return [...source.matchAll(/<(?:Button|IconButton|FocusableButton)\b/g)].map(({ index }) => {
    let depth = 0;
    let end = index;
    for (; end < source.length; end += 1) {
      const char = source[end];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      else if (char === ">" && depth === 0) break;
    }
    return source.slice(index, end);
  });
}

/** Unavailable while a write or a page's read is on its way, by the names TanStack's hooks give that. */
const WAITS = /disabled=\{[^{}]*\.(?:isPending|isFetchingNextPage)\b/;

describe("buttons that wait for the server", () => {
  // Quick add's Add showed nothing while it waited, and was pressed twice (#2089).
  it("take pending, or a group's press", () => {
    const missing = globSync("**/*.tsx", { cwd: SRC }).flatMap((file) =>
      buttonTags(readFileSync(path.join(SRC, file), "utf8"))
        .filter((tag) => WAITS.test(tag) && !/\bpending=|\{\.\.\.press\(/.test(tag))
        .map((tag) => `${file}: ${tag.replaceAll(/\s+/g, " ").slice(0, 120)}`),
    );
    expect(missing).toEqual([]);
  });
});
