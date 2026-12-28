// voice-entry.test.ts: when voice entry is offered, with stand-ins for the browser's recogniser, and how a result
// becomes the words put in the field.

import { describe, expect, it, vi } from "vitest";
import { transcriptOf, voiceEntryAvailable, type RecognitionClass } from "./voice-entry";

/**
 * A recogniser class whose `available()` answers as given.
 *
 * @param answer - What `available()` resolves to, or an error it rejects with.
 * @returns The class, and the spy on `available()`.
 */
function recogniser(answer: string | Error) {
  const available = vi.fn(() =>
    answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer),
  );
  // Only the static method is read, so a plain object stands in for the class.
  return { Recognition: { available } as unknown as RecognitionClass, available };
}

/**
 * The devices of a machine with a microphone and speakers.
 *
 * @returns Their kinds.
 */
const withMic = () => Promise.resolve(["audioinput", "audiooutput"]);

describe("voiceEntryAvailable", () => {
  it("LST-4: offers voice entry only when the language is on the device now", async () => {
    const yes = recogniser("available");
    expect(await voiceEntryAvailable("en-GB", yes.Recognition, withMic)).toBe(true);
    expect(yes.available).toHaveBeenCalledWith({ langs: ["en-GB"], processLocally: true });
  });

  it("LST-4: never where it would take a download, or isn't on the device at all", async () => {
    for (const answer of ["downloadable", "downloading", "unavailable"]) {
      expect(await voiceEntryAvailable("en-GB", recogniser(answer).Recognition, withMic)).toBe(
        false,
      );
    }
  });

  it("LST-4: never where the browser can't promise to stay on the device, or has no recogniser", async () => {
    const old = {} as unknown as RecognitionClass;
    expect(await voiceEntryAvailable("en-GB", old, withMic)).toBe(false);
    expect(await voiceEntryAvailable("en-GB", null, withMic)).toBe(false);
    const badTag = recogniser(new SyntaxError("bad tag")).Recognition;
    expect(await voiceEntryAvailable("en-GB", badTag, withMic)).toBe(false);
  });

  // Guards #1037: Chromium 153's available() crashed the page on a machine with no audio device, as in the E2E tests.
  it("LST-4: never asks the recogniser where the browser lists no microphone", async () => {
    for (const kinds of [[], ["audiooutput", "videoinput"]]) {
      const yes = recogniser("available");
      const listed = () => Promise.resolve(kinds);
      expect(await voiceEntryAvailable("en-GB", yes.Recognition, listed)).toBe(false);
      expect(yes.available).not.toHaveBeenCalled();
    }
  });
});

describe("transcriptOf", () => {
  it("joins each result's first alternative, with single spaces", () => {
    expect(transcriptOf([[{ transcript: " two " }], [{ transcript: "pints of milk " }]])).toBe(
      "two pints of milk",
    );
    expect(transcriptOf([[{ transcript: "eggs" }]])).toBe("eggs");
    expect(transcriptOf([])).toBe("");
  });
});
