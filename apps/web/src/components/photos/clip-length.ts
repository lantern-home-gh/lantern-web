// clip-length.ts: a clip's length as a video player shows it, minutes and two-digit seconds ("0:12").

/**
 * A clip's length as `m:ss`, rounded up to the second so a clip of 0.4 seconds isn't "0:00".
 *
 * @param durationMs - The length in milliseconds.
 * @returns The length, such as `0:12` or `1:05`.
 */
export function clipLength(durationMs: number): string {
  const seconds = Math.max(0, Math.ceil(durationMs / 1000));
  return `${String(Math.floor(seconds / 60))}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A clip's length in whole seconds, rounded up as {@link clipLength} rounds it, for its name in words.
 *
 * @param durationMs - The length in milliseconds.
 * @returns The seconds.
 */
export function clipSeconds(durationMs: number): number {
  return Math.max(0, Math.ceil(durationMs / 1000));
}
