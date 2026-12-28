// settle-room.test.ts: when a Home card's measured room counts as changed: never for the same room, and a flip
// between two rooms settles on the smaller.

import { describe, expect, it } from "vitest";
import { NO_ROOM, settleRoom, type RoomState } from "./settle-room";

/**
 * Runs measures through the guard, a frame apart.
 *
 * @param rooms - The rooms measured, in order.
 * @param gap - Milliseconds between measures.
 * @returns The room after each, and whether each changed it.
 */
function run(rooms: readonly number[], gap = 16): { room: number | null; changed: boolean }[] {
  let state: RoomState = NO_ROOM;
  return rooms.map((room, index) => {
    const step = settleRoom(state, room, index * gap);
    state = step.state;
    return { room: state.room, changed: step.changed };
  });
}

describe("settleRoom", () => {
  it("DASH-2: takes the first room and a real resize, and nothing for the same room again", () => {
    expect(run([200, 200.2, 260])).toEqual([
      { room: 200, changed: true },
      { room: 200, changed: false },
      { room: 260, changed: true },
    ]);
  });

  // #1824: a card flipping between N and N + 1 lines would measure itself on every frame.
  it("DASH-2: settles a flip between two rooms on the smaller, and stays there while it lasts", () => {
    expect(run([200, 240, 200, 240, 200, 240])).toEqual([
      { room: 200, changed: true },
      { room: 240, changed: true },
      { room: 200, changed: true },
      { room: 200, changed: false },
      { room: 200, changed: false },
      { room: 200, changed: false },
    ]);
  });

  it("DASH-2: lets a room outside the flip through as a real resize", () => {
    expect(run([200, 240, 200, 240, 320]).at(-1)).toEqual({ room: 320, changed: true });
  });

  it("DASH-2: takes a room back at an earlier one after a while as a resize, not a flip", () => {
    expect(run([200, 240, 200], 2000).at(-1)).toEqual({ room: 200, changed: true });
    expect(run([240, 200, 240], 2000).at(-1)).toEqual({ room: 240, changed: true });
  });
});
