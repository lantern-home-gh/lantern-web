// screensaver-cards-choice.test.ts: the screensaver's dashboard cards: what's left of today, which cards show, in
// which order, which one is on screen, and when it has changed.

import { Temporal, type Occurrence } from "@app/shared";
import { describe, expect, it } from "vitest";
import { agendaLeft, cardAt, cardKey, shownCards } from "./screensaver-cards-choice";

const today = Temporal.PlainDate.from("2031-03-12");
const zone = "UTC";

/**
 * A timed occurrence today.
 *
 * @param id - Its id, also its title.
 * @param start - Its start, as HH:MM.
 * @param end - Its end, as HH:MM.
 * @returns The occurrence.
 */
function timed(id: string, start: string, end: string): Occurrence {
  return {
    eventId: id,
    title: id,
    memberIds: [],
    when: {
      allDay: false,
      start: Temporal.Instant.from(`2031-03-12T${start}:00Z`),
      end: Temporal.Instant.from(`2031-03-12T${end}:00Z`),
    },
  } as unknown as Occurrence;
}

describe("agendaLeft", () => {
  it("PHO-3: keeps today's events not over yet, the first few", () => {
    const now = Temporal.Instant.from("2031-03-12T10:00:00Z");
    const left = agendaLeft(
      [
        timed("breakfast", "08:00", "09:00"),
        timed("dentist", "09:30", "10:30"),
        timed("lunch", "12:00", "13:00"),
        timed("swim", "16:00", "17:00"),
        timed("dinner", "18:00", "19:00"),
      ],
      today,
      now,
      zone,
    );
    expect(left.map((occurrence) => occurrence.title)).toEqual(["dentist", "lunch", "swim"]);
  });
});

describe("shownCards", () => {
  const line = (text: string) => ({ lead: null, text });

  it("PHO-3: shows the chosen cards with something to say, in their own order", () => {
    const cards = shownCards(["agenda", "meal", "countdowns"], {
      agenda: [{ title: "Today", lines: [] }],
      meal: [{ title: "Tonight", lines: [line("Tacos")] }],
      countdowns: [
        { title: "Countdowns", lines: [] },
        { title: "To-dos", lines: ["a", "b", "c", "d"].map(line) },
      ],
    });
    expect(cards.map((card) => card.kind)).toEqual(["meal", "countdowns"]);
    // An empty group is left out, and a long one trimmed.
    expect(cards[1]?.groups).toEqual([{ title: "To-dos", lines: ["a", "b", "c"].map(line) }]);
  });

  it("PHO-3: shows none the settings left out", () => {
    const groups = { title: "x", lines: [line("y")] };
    expect(
      shownCards(["meal"], { agenda: [groups], meal: [groups], countdowns: [groups] }).map(
        (card) => card.kind,
      ),
    ).toEqual(["meal"]);
  });
});

describe("cardAt", () => {
  it("PHO-3: shows each card in turn, then round again", () => {
    const cards = ["agenda", "meal"];
    expect([0, 1, 2, 3].map((step) => cardAt(cards, step))).toEqual([
      "agenda",
      "meal",
      "agenda",
      "meal",
    ]);
    // Typed, since an empty array alone makes the card `never` and the result plain `undefined`, which the lint
    // reads as a void expression.
    expect(cardAt<string>([], 4)).toBeUndefined();
  });
});

describe("cardKey", () => {
  // The corner crossfades when the key changes (#1643): a line done or gone while its card shows must change it, and a
  // card read again with the same lines must not, or it would fade every minute with the clock.
  it("PHO-3: changes with what a card shows, and only then", () => {
    const agenda = {
      kind: "agenda" as const,
      groups: [{ title: "Today", lines: [{ lead: "4:30 PM", text: "Swimming" }] }],
    };
    expect(cardKey(agenda)).toBe(cardKey(structuredClone(agenda)));
    expect(cardKey(agenda)).not.toBe(
      cardKey({
        ...agenda,
        groups: [{ title: "Today", lines: [{ lead: "5:00 PM", text: "Swimming" }] }],
      }),
    );
    expect(cardKey(agenda)).not.toBe(cardKey({ ...agenda, kind: "meal" }));
    // A line reading as a group's title is still a line.
    expect(
      cardKey({
        kind: "countdowns",
        groups: [{ title: "Countdowns", lines: [{ lead: null, text: "To-dos" }] }],
      }),
    ).not.toBe(
      cardKey({
        kind: "countdowns",
        groups: [
          { title: "Countdowns", lines: [] },
          { title: "To-dos", lines: [] },
        ],
      }),
    );
  });
});
