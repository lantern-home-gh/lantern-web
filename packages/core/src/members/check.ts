// check.ts: the check every write that names members makes first: each one an active member of the household.

import type { Tx } from "../db";
import { ValidationFailedError } from "../errors";

/**
 * Checks that every id is an active member, once.
 *
 * @param tx - The transaction.
 * @param ids - The members to assign.
 * @param options - What else to check.
 * @param options.contributor - False to refuse the contributor too, where only the other members belong, as on a list
 *   item (MEM-1: the contributor's app is Photos alone). True by default.
 * @returns The ids without duplicates.
 * @throws ValidationFailedError `unknown_member` for an id that isn't an active member, or is the contributor when
 *   `contributor` is false.
 */
export async function checkMembers(
  tx: Tx,
  ids: readonly string[],
  { contributor = true }: { readonly contributor?: boolean } = {},
): Promise<string[]> {
  const unique = [...new Set(ids)];
  const found = await tx.member.count({
    where: {
      id: { in: unique },
      active: true,
      ...(contributor ? {} : { role: { not: "contributor" } }),
    },
  });
  if (found !== unique.length) {
    throw new ValidationFailedError(
      "Every member must be an active household member.",
      "unknown_member",
    );
  }
  return unique;
}
