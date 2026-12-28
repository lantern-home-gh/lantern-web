// api-paths.test.ts: no client code passes apiFetch a path that already starts with /api/v1, which apiFetch adds.

// Guards #992: every push call went to /api/v1/api/v1/push/…, a 404, and nothing noticed until a read of the code.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SOURCE = join(import.meta.dirname, "..");

/**
 * Every TypeScript file under a directory, tests left out.
 *
 * @param dir - Where to look.
 * @returns Their paths.
 */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

describe("apiFetch's paths", () => {
  it("never repeat /api/v1, which apiFetch adds itself", () => {
    const repeated = sources(SOURCE).filter((path) =>
      /apiFetch\([^,]+,\s*[`"']\/api\/v1/.test(readFileSync(path, "utf8")),
    );
    expect(repeated).toEqual([]);
  });
});
