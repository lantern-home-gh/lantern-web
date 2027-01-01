// lint-rules.test.ts: proves the ESLint config enforces the commenting standard's doc-comment and TODO rules on real files.

import { join } from "node:path";
import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

const repoRoot = join(import.meta.dirname, "..");
const fixtures = join(import.meta.dirname, "fixtures", "lint");

/** Rule ID and line of each problem ESLint reports for a fixture, in report order. */
type Problem = [ruleId: string | null, line: number];

let eslint: ESLint;

beforeAll(() => {
  // ignore: false, because the config ignores scripts/fixtures/ in normal runs.
  eslint = new ESLint({ cwd: repoRoot, ignore: false });
});

/**
 * Lints one fixture with the repository's real config.
 *
 * @param name - File name under scripts/fixtures/lint.
 * @returns The problems reported.
 */
async function lint(name: string): Promise<Problem[]> {
  const [result] = await eslint.lintFiles([join(fixtures, name)]);
  return (result?.messages ?? []).map((message): Problem => [message.ruleId, message.line]);
}

// Type-aware linting starts a TypeScript program, which takes a few seconds the first time.
describe("lint rules", { timeout: 60_000 }, () => {
  it("reports exported functions, arrow functions, classes, and default exports that have no TSDoc", async () => {
    expect(await lint("missing-doc-comment.ts")).toEqual([
      ["jsdoc/require-jsdoc", 3],
      ["jsdoc/require-jsdoc", 7],
      ["jsdoc/require-jsdoc", 9],
      ["jsdoc/require-jsdoc", 13],
    ]);
  });

  it("reports TODO and FIXME markers without an issue reference, but not TODO(#12) or the word in prose", async () => {
    expect(await lint("bare-todo.ts")).toEqual([
      ["local/todo-requires-issue", 3],
      ["local/todo-requires-issue", 4],
      ["local/todo-requires-issue", 6],
    ]);
  });

  // Dates and times use Temporal. Date may appear only where Prisma hands one over, and in tests.
  it("reports new Date() and Date.now(), but not the Date type", async () => {
    expect(await lint("new-date.ts")).toEqual([
      ["no-restricted-syntax", 14],
      ["no-restricted-syntax", 15],
    ]);
  });

  // A named or default z keeps every zod locale in the browser bundle, which Turbopack can't leave out (#478).
  it("reports zod imported by name or as a default, but not as a namespace or a type", async () => {
    // The fixture imports zod four ways, which other rules (duplicate imports) report too; this one is the subject.
    const problems = (await lint("zod-import.ts")).filter(
      ([rule]) => rule === "no-restricted-syntax",
    );
    expect(problems).toEqual([
      ["no-restricted-syntax", 4],
      ["no-restricted-syntax", 6],
    ]);
  });

  // Bun's Temporal has nanoseconds, which storage drops, so an instant made with them differs once read back (#322).
  it("reports Temporal.Now.instant(), but not nowInstant() or Temporal.Now's other clocks", async () => {
    expect(await lint("now-instant.ts")).toEqual([["no-restricted-syntax", 13]]);
  });

  // Prisma joins findUnique calls made in the same moment into a query it refuses for a boolean key (#2196).
  it("reports findUnique on a table of one row, but not findFirst or another key", async () => {
    expect(await lint("one-row-read.ts")).toEqual([["no-restricted-syntax", 13]]);
  });

  // A shared screen that pushed an app path would take a wall display to /app and on to /login (#222).
  it("reports appPath imported into a shared screen", async () => {
    expect(await lint("shared-screen/uses-app-path.ts")).toEqual([["no-restricted-imports", 3]]);
  });

  it("accepts exports documented to the standard and undocumented private helpers", async () => {
    expect(await lint("documented.ts")).toEqual([]);
  });

  // The standard allows a one-line summary for components; requiring @param on props would make every component noisy.
  it("requires only a summary on components, and still reports an undocumented one", async () => {
    expect(await lint("components.tsx")).toEqual([["jsdoc/require-jsdoc", 8]]);
  });
});
