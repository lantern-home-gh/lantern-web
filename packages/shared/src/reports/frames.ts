// frames.ts: an error's stack as reports carry it: each frame's file, function, line, and column, read from V8's,
// Firefox's, and Safari's stack formats.

// TEL-2, TEL-3 (#1873, SPEC Section 6.21). A frame's file loses its query string and fragment, which can hold a token;
// a frame that doesn't read is left out rather than sent as text.
import type { ReportFrame } from "./schemas";

/** The most frames a report keeps, as its schema allows. */
const MAX_FRAMES = 50;

/** V8: `    at fn (file:1:2)` or `    at file:1:2`, and `async fn` or `new Fn` before the name. */
const V8_FRAME = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/u;

/** Firefox and Safari: `fn@file:1:2`, or `@file:1:2` for code at the top level. */
const GECKO_FRAME = /^(.*?)@(.+?):(\d+):(\d+)$/u;

/**
 * A web address's scheme and host, wherever it stands in a frame. NOTE: not only at the start: a V8 eval frame names
 * the script that compiled it inside its file (`eval at compile (https://host/x.js:1:2), <anonymous>`), as zod's
 * compiled parsers do, and a blob's is `blob:https://host/…`; a household's own address must never be reported (#1924).
 */
const ORIGIN = /[a-z][a-z0-9+.-]*:\/\/[^/\s)]*/giu;

/**
 * A file as a frame keeps it: no origin anywhere in it (a household's own address names it), query string, fragment,
 * or spaces, and at most 200 characters.
 *
 * @param file - The file as the stack names it.
 * @returns The file, such as `/_next/static/chunks/app.js`.
 */
function frameFile(file: string): string {
  return file
    .replace(ORIGIN, "")
    .replace(/[?#].*$/u, "")
    .replace(/\s/gu, "")
    .slice(0, 200);
}

/**
 * A function's name as a frame keeps it, or null for none: no origin anywhere in it, as for a file, and at most 100
 * characters.
 *
 * @param name - The name as the stack gives it.
 * @returns The name, or null.
 */
function frameFunction(name: string | undefined): string | null {
  const trimmed = name?.replace(ORIGIN, "").trim() ?? "";
  return trimmed === "" ? null : trimmed.slice(0, 100);
}

/**
 * The frames of an error's stack, innermost first, as the stack lists them.
 *
 * @param stack - The error's `stack`, or nothing.
 * @returns At most 50 frames; none for a stack that doesn't read.
 */
export function stackFrames(stack: string | undefined): ReportFrame[] {
  const frames: ReportFrame[] = [];
  for (const line of (stack ?? "").split("\n")) {
    if (frames.length >= MAX_FRAMES) break;
    const match = V8_FRAME.exec(line) ?? GECKO_FRAME.exec(line.trim());
    if (match === null) continue;
    const [, name, file, row, column] = match;
    if (file === undefined || row === undefined || column === undefined) continue;
    frames.push({
      file: frameFile(file),
      function: frameFunction(name),
      line: Number(row),
      column: Number(column),
    });
  }
  return frames;
}
