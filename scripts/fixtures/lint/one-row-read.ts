// one-row-read.ts: a table of one row read with findUnique, which the rule must report; findFirst and another key pass.

/** A stand-in for Prisma's delegate, which this folder can't import; the rule reads only the syntax. */
declare const table: { findUnique(query: object): unknown; findFirst(query: object): unknown };

/**
 * Reads a row the banned way and the allowed ways.
 *
 * @returns The rows.
 */
export function rows(): unknown[] {
  return [
    table.findUnique({ where: { singleton: true } }),
    table.findFirst({ where: { singleton: true } }),
    table.findUnique({ where: { id: "1" } }),
  ];
}
