// voice-entry.ts: speaking an item into quick add, only where the browser recognises speech on the device itself, with
// the household's language already installed (docs/decisions/314-voice-entry.md).

// No audio and no text leaves the device: every recognition has `processLocally`, and Lantern never calls
// `SpeechRecognition.install()`, which would download a language pack from the browser's maker (SPEC Section 9).
"use client";

import { useEffect, useRef, useState } from "react";

/** The parts of the Web Speech API's recogniser that Lantern uses, which TypeScript's DOM types don't all have yet. */
interface Recognition {
  lang: string;
  processLocally: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult:
    ((event: { readonly results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

/** The recogniser's class, with the static `available()` that on-device recognition comes with. */
export interface RecognitionClass {
  new (): Recognition;
  available?: (options: { langs: string[]; processLocally: boolean }) => Promise<string>;
}

/**
 * The browser's recogniser, or null where it has none.
 *
 * @returns The class, unprefixed or Chromium's prefixed one.
 */
function recognitionClass(): RecognitionClass | null {
  const scope = window as unknown as {
    SpeechRecognition?: RecognitionClass;
    webkitSpeechRecognition?: RecognitionClass;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** The kinds of media device the browser lists, such as `audioinput`; none where it can't list them. */
export type DeviceKinds = () => Promise<readonly string[]>;

/**
 * The kinds of the browser's media devices. The kinds are listed before any permission is asked for; only their names
 * wait for one.
 *
 * @returns Each device's kind, or none where the page can't list them (an insecure origin has no `mediaDevices`).
 */
async function deviceKinds(): Promise<readonly string[]> {
  try {
    return (await navigator.mediaDevices.enumerateDevices()).map((device) => device.kind);
  } catch {
    return [];
  }
}

/**
 * Whether a language can be recognised on the device now: only `available`, never `downloadable`, which would take a
 * download Lantern doesn't ask for. A browser without `available()` can't promise to stay on the device, so it's no.
 *
 * @param lang - The household's language, a BCP 47 tag such as `en-GB`.
 * @param Recognition - The recogniser's class; the browser's by default.
 * @param kinds - The media devices' kinds; the browser's by default.
 * @returns True when voice entry may be offered.
 */
export async function voiceEntryAvailable(
  lang: string,
  Recognition: RecognitionClass | null = recognitionClass(),
  kinds: DeviceKinds = deviceKinds,
): Promise<boolean> {
  if (Recognition?.available === undefined) return false;
  // NOTE: Chromium 153 crashes the page's renderer when available() runs on a machine with no audio device (#1037),
  // which no catch can stop, so it's asked only where there's a microphone, without which nothing could be heard.
  if (!(await kinds()).includes("audioinput")) return false;
  try {
    return (await Recognition.available({ langs: [lang], processLocally: true })) === "available";
  } catch {
    // An invalid tag, or a document no longer active.
    return false;
  }
}

/**
 * The words recognised, from a result event's first alternative of each result.
 *
 * @param results - The event's results.
 * @returns The transcript, its spaces single and trimmed.
 */
export function transcriptOf(results: ArrayLike<ArrayLike<{ transcript: string }>>): string {
  return Array.from(results, (result) => result[0]?.transcript ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Voice entry for one field: whether it's offered here, whether it's listening, and a toggle.
 *
 * @param lang - The household's language.
 * @param enabled - Whether to offer it at all.
 * @returns `available`, `listening`, and `toggle(onText)`, which starts listening, handing the words to `onText`, or
 *   stops.
 * Side effects: asks for the microphone when listening starts, as the browser does for any recognition.
 */
export function useVoiceEntry(
  lang: string,
  enabled: boolean,
): {
  readonly available: boolean;
  readonly listening: boolean;
  readonly toggle: (onText: (text: string) => void) => void;
} {
  const [available, setAvailable] = useState(false);
  const [listening, setListening] = useState(false);
  const current = useRef<Recognition | null>(null);
  useEffect(() => {
    if (!enabled) return undefined;
    let live = true;
    void voiceEntryAvailable(lang).then((yes) => {
      if (live) setAvailable(yes);
    });
    return () => {
      live = false;
      current.current?.abort();
    };
  }, [lang, enabled]);
  const toggle = (onText: (text: string) => void) => {
    if (current.current !== null) {
      current.current.stop();
      return;
    }
    const Recognition = recognitionClass();
    if (Recognition === null) return;
    const recognition = new Recognition();
    recognition.lang = lang;
    // On the device, always: never the browser maker's servers.
    recognition.processLocally = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const text = transcriptOf(event.results);
      if (text !== "") onText(text);
    };
    recognition.onerror = () => {
      current.current = null;
      setListening(false);
    };
    recognition.onend = () => {
      current.current = null;
      setListening(false);
    };
    current.current = recognition;
    setListening(true);
    recognition.start();
  };
  return { available: enabled && available, listening, toggle };
}
