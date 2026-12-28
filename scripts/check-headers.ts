// scripts/check-headers.ts: fails when a source file doesn't start with a header saying what it is for, or in code,
// with one past two lines or naming a requirement ID (SPEC Section 0.1); CI runs it.

import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** How one kind of file writes comments, and which lines may legitimately come before the header. */
interface CommentStyle {
  /** Prefixes that open a comment. */
  readonly markers: readonly string[];
  /** Lines allowed above the header, such as a shebang or a Dockerfile parser directive. */
  readonly preamble?: RegExp;
  /**
   * Whether the header also keeps to two lines and names no requirement ID. Code and schemas only: a migration can't
   * change once merged, and the rule was never extended to configuration files.
   */
  readonly strict?: boolean;
}

/** A file that is missing its header, with the reason. */
export interface Violation {
  /** Path relative to the scanned root, with forward slashes. */
  readonly path: string;
  readonly reason: string;
}

const SHEBANG = /^#!/;
const SCRIPT: CommentStyle = { markers: ["//", "/*"], preamble: SHEBANG, strict: true };
const SLASH: CommentStyle = { markers: ["//", "/*"] };
const HASH: CommentStyle = { markers: ["#"] };
const SHELL: CommentStyle = { markers: ["#"], preamble: SHEBANG };
// Parser directives must be the first lines of a Dockerfile, so the header goes below them.
const DOCKERFILE: CommentStyle = { markers: ["#"], preamble: /^#\s*(syntax|escape|check)\s*=/i };

/** The longest a header may run; anything more about the file goes below it, after a blank line (SPEC Section 0.1). */
const MAX_HEADER_LINES = 2;

/**
 * A requirement ID ("LST-9"), which a header doesn't name: IDs go stale when code moves (SPEC Section 0.1). The
 * prefixes are SPEC's own, so "SHA-256" and "UTF-8" aren't IDs; check-headers.test.ts fails when SPEC defines one
 * this doesn't list.
 */
const REQUIREMENT_ID =
  /\b(?:AI|APP|BUD|CAL|CHR|DASH|DSP|EML|FB|HOST|LNK|LST|MEAL|MEM|OPS|PHO|RWD|SET|SITE|TEL|THM)-\d+\b/;

/** Dotfiles that support "#" comments and are checked like any other source file. */
const HASH_DOTFILES = new Set([
  ".gitignore",
  ".gitattributes",
  ".dockerignore",
  ".prettierignore",
  ".npmrc",
]);

/** Directory names never scanned: version control, dependencies, build output, and runtime data. */
const SKIPPED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
  "data",
  "postgres",
]);

/** Paths, relative to the root, that are never scanned: fixtures that omit headers on purpose, and generated code. */
const SKIPPED_PATHS = new Set([
  "scripts/fixtures",
  "packages/core/src/generated",
  "apps/web/next-env.d.ts",
]);

/**
 * Returns the comment style of a file type that must carry a header.
 *
 * @param path - File path; only the file name is used.
 * @returns The style, or undefined for file types that can't hold comments (JSON, Markdown) or are generated.
 */
export function commentStyleFor(path: string): CommentStyle | undefined {
  const name = basename(path);
  if (/\.[cm]?[jt]sx?$/.test(name)) return SCRIPT;
  // tsconfig files are JSON with comments; other JSON can't hold comments and is documented in docs/.
  if (/^tsconfig.*\.json$/.test(name)) return SLASH;
  if (name.endsWith(".css")) return { markers: ["/*"] };
  if (name.endsWith(".prisma")) return { markers: ["//"], strict: true };
  if (name.endsWith(".sql")) return { markers: ["--"] };
  if (name.endsWith(".sh")) return SHELL;
  if (/\.ya?ml$/.test(name) || name.endsWith(".toml")) return HASH;
  if (name === "Dockerfile" || name.startsWith("Dockerfile.") || name.endsWith(".Dockerfile")) {
    return DOCKERFILE;
  }
  if (name.endsWith(".env.example")) return HASH;
  if (HASH_DOTFILES.has(name)) return HASH;
  return undefined;
}

/**
 * Checks that file content opens with a header comment that has some text in it, and for a strict style, one of at
 * most two lines that names no requirement ID.
 *
 * @param content - The whole file.
 * @param style - The file type's comment style.
 * @returns A reason the header is missing or breaks a rule, or undefined when it passes.
 */
export function checkContent(content: string, style: CommentStyle): string | undefined {
  const expected = `expected a header comment starting with ${style.markers.map((m) => `"${m}"`).join(" or ")}`;
  const lines = content.replace(/^\uFEFF/, "").split(/\r?\n/);

  let index = 0;
  while (
    index < lines.length &&
    (lines[index]?.trim() === "" || style.preamble?.test(lines[index] ?? ""))
  ) {
    index += 1;
  }

  const first = lines[index]?.trim() ?? "";
  const marker = style.markers.find((m) => first.startsWith(m));
  if (marker === undefined) return expected;

  // A block comment's text may start on the line after "/*", so read up to its end; a line comment's header runs
  // until the first line that isn't one.
  let text = first.slice(marker.length);
  let end = index;
  if (marker === "/*") {
    while (!text.includes("*/") && end + 1 < lines.length) {
      end += 1;
      text += ` ${lines[end] ?? ""}`;
    }
    text = text.split("*/")[0] ?? "";
  } else {
    while (lines[end + 1]?.trim().startsWith(marker) === true) {
      end += 1;
      text += ` ${lines[end]?.trim().slice(marker.length) ?? ""}`;
    }
  }
  if (!/\p{L}/u.test(text)) return `${expected}, with text saying what the file is for`;
  if (style.strict !== true) return undefined;
  // A block's own delimiter lines ("/**", " */") hold no text, so they don't count; every line comment does.
  const { length } = lines
    .slice(index, end + 1)
    .filter((line) => marker !== "/*" || /\p{L}/u.test(line.replace(/\/\*+|\*+\//g, "")));
  if (length > MAX_HEADER_LINES) {
    return `the header runs to ${String(length)} lines: keep it to two, and put the rest below it after a blank line`;
  }
  const id = REQUIREMENT_ID.exec(text);
  return id === null
    ? undefined
    : `the header names ${id[0]}: requirement IDs go stale when code moves, so leave them out`;
}

/**
 * Lists the files under a root that must carry a header, skipping dependencies, build output, and fixtures.
 *
 * @param root - Directory to scan.
 * @returns Paths relative to the root, with forward slashes, sorted.
 */
export function findSourceFiles(root: string): string[] {
  const found: string[] = [];
  const walk = (relativeDir: string): void => {
    for (const entry of readdirSync(join(root, relativeDir), { withFileTypes: true })) {
      const relativePath = relativeDir === "" ? entry.name : `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name) && !SKIPPED_PATHS.has(relativePath)) {
          walk(relativePath);
        }
      } else if (
        entry.isFile() &&
        !SKIPPED_PATHS.has(relativePath) &&
        commentStyleFor(entry.name) !== undefined
      ) {
        found.push(relativePath);
      }
    }
  };
  walk("");
  return found.sort();
}

/**
 * Checks every source file under a root.
 *
 * @param root - Directory to scan.
 * @returns One violation per file without a header; empty when all files pass.
 */
export function checkHeaders(root: string): Violation[] {
  const violations: Violation[] = [];
  for (const path of findSourceFiles(root)) {
    const style = commentStyleFor(path);
    if (style === undefined) continue;
    const reason = checkContent(readFileSync(join(root, path), "utf8"), style);
    if (reason !== undefined) violations.push({ path, reason });
  }
  return violations;
}

if (import.meta.main) {
  const root = process.argv[2] ?? process.cwd();
  const violations = checkHeaders(root);
  for (const { path, reason } of violations) console.error(`${path}: ${reason}`);
  if (violations.length > 0) {
    console.error(
      `check-headers: ${String(violations.length)} file(s) whose header is missing or breaks SPEC Section 0.1`,
    );
    process.exitCode = 1;
  } else {
    console.log(`check-headers: ${String(findSourceFiles(root).length)} files OK`);
  }
}
