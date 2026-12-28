// nav-direction.ts: which way the phone app's screens move when the path changes: a push deeper, a pop back, a
// crossfade between sections, or nothing at all. Pure, so the shell's transitions and their tests share it.

// The rules are docs/decisions/1625-phone-transitions.md's. Only the app's own paths move: a display never slides.

/** How a screen change is drawn: sliding in from the right, sliding back out to it, a crossfade, or not at all. */
export type NavDirection = "push" | "pop" | "fade" | "none";

/** One move the app made, kept so going back through the browser's history can reverse it. */
export interface NavMove {
  readonly from: string;
  readonly to: string;
  readonly direction: NavDirection;
}

/** The sections whose `new` and `<id>/edit` open a dialog over the board, not a page of their own. */
const BOARDS = new Set(["lists", "todos"]);

/**
 * The page a path shows, as its segments under `/app`: the path itself, less the part that opens a dialog over Lists'
 * or To-dos' board (`/app/lists/new`, `/app/todos/<id>/edit`), since the page behind it stays where it was.
 *
 * @param path - A path, with or without a query.
 * @returns The segments under `/app` (none for Home), or null for a path outside the app.
 */
export function pageOf(path: string): readonly string[] | null {
  const [root, ...segments] = (path.split("?")[0] ?? "").split("/").filter((s) => s !== "");
  if (root !== "app") return null;
  const [tab, item, action] = segments;
  if (tab !== undefined && BOARDS.has(tab)) {
    if (item === "new") return [tab];
    if (action === "edit" && item !== undefined) return [tab, item];
  }
  return segments;
}

/**
 * Whether one page's segments start another's.
 *
 * @param outer - The shorter path's segments.
 * @param inner - The longer one's.
 * @returns True when `inner` is `outer` or under it.
 */
function startsWith(outer: readonly string[], inner: readonly string[]): boolean {
  return outer.length <= inner.length && outer.every((segment, index) => inner[index] === segment);
}

/**
 * Which way a move between two of the app's paths goes, by the paths alone.
 *
 * - The same page (a change of query, a dialog over a board) doesn't move.
 * - A page under the one shown (a list from Lists, a recipe from the recipe box) is a push, and the reverse a pop.
 *   Home is `/app` itself, so every other page is under it.
 * - Otherwise the deeper page is a push, the shallower a pop, and pages as deep as each other (one section to
 *   another) crossfade.
 *
 * @param from - The path shown.
 * @param to - The path going to.
 * @returns The direction; `none` when either path is outside the app.
 */
export function navDirection(from: string, to: string): NavDirection {
  const a = pageOf(from);
  const b = pageOf(to);
  if (a === null || b === null) return "none";
  if (a.length === b.length && startsWith(a, b)) return "none";
  if (startsWith(a, b)) return "push";
  if (startsWith(b, a)) return "pop";
  if (b.length > a.length) return "push";
  return b.length < a.length ? "pop" : "fade";
}

/**
 * The reverse of a direction, for going back the way a move came.
 *
 * @param direction - The move's direction.
 * @returns A pop for a push and a push for a pop; a crossfade or nothing stays as it is.
 */
export function reverseDirection(direction: NavDirection): NavDirection {
  if (direction === "push") return "pop";
  return direction === "pop" ? "push" : direction;
}

/**
 * Which way the browser's Back or Forward moves. The latest move the app made between the two paths decides: Back
 * reverses it (a tab switched from the bottom bar crossfades back, a pushed page pops) and Forward repeats it. Without
 * one, as after a reload, the paths decide.
 *
 * @param moves - The app's moves so far, oldest first.
 * @param from - The path shown before the history moved.
 * @param to - The path it moved to.
 * @returns The direction.
 */
export function popDirection(moves: readonly NavMove[], from: string, to: string): NavDirection {
  const a = pageOf(from)?.join("/");
  const b = pageOf(to)?.join("/");
  const move = moves.findLast((m) => {
    const mFrom = pageOf(m.from)?.join("/");
    const mTo = pageOf(m.to)?.join("/");
    return (mFrom === a && mTo === b) || (mFrom === b && mTo === a);
  });
  if (move === undefined || a === undefined || b === undefined) return navDirection(from, to);
  return pageOf(move.from)?.join("/") === a ? move.direction : reverseDirection(move.direction);
}
