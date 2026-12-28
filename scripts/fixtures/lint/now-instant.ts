// now-instant.ts: the bare Temporal clock, which the rule must report; nowInstant() and Temporal.Now's other clocks pass.

/** Stand-ins for @app/shared's exports, which this folder can't import; the rule reads only the syntax. */
declare const Temporal: { Now: { instant(): unknown; plainDateISO(zone: string): unknown } };
declare function nowInstant(): unknown;

/**
 * Reads the clock the banned way and the allowed ways.
 *
 * @returns Now at full precision, to the millisecond, and today's date.
 */
export function now(): unknown[] {
  return [Temporal.Now.instant(), nowInstant(), Temporal.Now.plainDateISO("UTC")];
}
