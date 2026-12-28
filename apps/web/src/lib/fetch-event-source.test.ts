// fetch-event-source.test.ts: reading server-sent events from text as it arrives, for the mobile app's change stream.

import { describe, expect, it } from "vitest";
import { readEvents } from "./fetch-event-source";

/**
 * Feeds chunks through readEvents as a stream would deliver them.
 *
 * @param chunks - The text, in the pieces it arrives in.
 * @returns Every event read, and what was left over.
 */
function read(chunks: string[]): { events: [string, string][]; rest: string } {
  const events: [string, string][] = [];
  let rest = "";
  for (const chunk of chunks) {
    rest = readEvents(rest + chunk, (type, data) => {
      events.push([type, data]);
    });
  }
  return { events, rest };
}

describe("readEvents", () => {
  it("APP-6: reads named events, with data split across chunks, and keeps an unfinished one for later", () => {
    const { events, rest } = read([
      'event: hello\ndata: {"build":"a',
      'bc"}\n\nevent: changed\ndata: {"entity":"list"}\n\nevent: changed\ndata: {"en',
    ]);
    expect(events).toEqual([
      ["hello", '{"build":"abc"}'],
      ["changed", '{"entity":"list"}'],
    ]);
    expect(rest).toBe('event: changed\ndata: {"en');
  });

  it("skips comments such as the heartbeat, joins data lines, and names an unnamed event message", () => {
    const { events } = read([
      ": heartbeat\n\ndata: one\ndata: two\n\r\n",
      "event: reset\ndata:\n\n",
    ]);
    expect(events).toEqual([
      ["message", "one\ntwo"],
      ["reset", ""],
    ]);
  });
});
