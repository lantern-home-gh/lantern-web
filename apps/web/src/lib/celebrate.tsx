// celebrate.tsx: a celebration's chime: a short rising chord made in Web Audio, played only while the household has
// the sound on and never during a display's night hours.
"use client";

import { createContext, use } from "react";
import { useHousehold } from "./queries";

/** Whether celebrations stay silent here: a display's night hours, or its sleep button. The display shell sets it. */
export const CelebrationQuietContext = createContext(false);

/** The chord: C, E, and G an octave over middle C's octave, each a little after the last, in hertz. */
const NOTES = [1046.5, 1318.5, 1568] as const;

/** The audio context, made on the first chime: browsers allow one only after a tap, which a celebration follows. */
let audio: AudioContext | undefined;

/**
 * Plays the chime: three soft sine notes, each fading out within half a second. Does nothing where Web Audio doesn't
 * exist.
 *
 * Side effects: makes the page's one AudioContext on first use, and plays through it.
 */
function chime(): void {
  if (typeof AudioContext === "undefined") return;
  audio ??= new AudioContext();
  const start = audio.currentTime;
  for (const [index, frequency] of NOTES.entries()) {
    const at = start + index * 0.09;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.15, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.45);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.5);
  }
}

/**
 * The celebration's sound for a screen: the household's switch (`celebrationSound`, off by default), silenced by
 * {@link CelebrationQuietContext}.
 *
 * @returns A function that plays the chime when it should, and otherwise does nothing.
 */
export function useCelebrationSound(): () => void {
  const quiet = use(CelebrationQuietContext);
  const on = useHousehold().data?.settings.celebrationSound ?? false;
  return () => {
    if (on && !quiet) chime();
  };
}
