// settle-room.ts: when a Home card's measured room counts as changed, pure: never for the same room again, and a room
// flipping between two heights settles on the smaller, so a card can't keep measuring itself.

// #1824 (docs/decisions/1797-dashboard-layout.md, "The editor's drags"). A card that shows more lines for more room
// could, if what it shows ever moved what it measures, flip between N and N + 1 lines on every frame, keeping the
// page too busy to answer a press.

/** Closer than this, in screen pixels, two rooms are the same: sub-pixel layout differs between measures. */
export const SAME_ROOM = 0.5;

/** A room back at the one before the last within this long, in milliseconds, is a flip, not a resize. */
export const FLIP_MS = 1000;

/** What the guard remembers between measures. */
export interface RoomState {
  /** The room the card is given. */
  readonly room: number | null;
  /** The room before it, and when it changed from that. */
  readonly previous: number | null;
  readonly at: number;
  /** The two rooms a flip goes between, while it lasts; the card keeps the smaller. */
  readonly pair: readonly [number, number] | null;
}

/** Nothing measured yet. */
export const NO_ROOM: RoomState = { room: null, previous: null, at: 0, pair: null };

/**
 * Whether two rooms are the same.
 *
 * @param a - One room.
 * @param b - The other.
 * @returns Whether they're within {@link SAME_ROOM} of each other.
 */
function same(a: number, b: number): boolean {
  return Math.abs(a - b) < SAME_ROOM;
}

/**
 * A measure's room, after the guard: the same room again changes nothing; a room back at the one before the last
 * within {@link FLIP_MS} starts a flip, which keeps the smaller of the two for as long as measures stay on them; any
 * other room is a real resize and is taken as it is.
 *
 * @param state - What the guard remembers.
 * @param next - The room just measured.
 * @param now - The time, in milliseconds.
 * @returns The guard's state after it, and whether the room the card is given changed.
 */
export function settleRoom(
  state: RoomState,
  next: number,
  now: number,
): { readonly state: RoomState; readonly changed: boolean } {
  const { room, previous, pair } = state;
  if (pair !== null && (same(next, pair[0]) || same(next, pair[1]))) {
    return { state, changed: false };
  }
  if (room !== null && same(next, room)) return { state, changed: false };
  if (room !== null && previous !== null && same(next, previous) && now - state.at < FLIP_MS) {
    const low = Math.min(next, room);
    const flip: readonly [number, number] = [low, Math.max(next, room)];
    return { state: { room: low, previous, at: state.at, pair: flip }, changed: !same(low, room) };
  }
  return { state: { room: next, previous: room, at: now, pair: null }, changed: true };
}
