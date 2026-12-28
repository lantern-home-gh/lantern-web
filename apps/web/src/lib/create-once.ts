// create-once.ts: an editor's create, sent with an id minted once for the record, read as saved when the server says
// the id is taken, so trying a save again after a lost answer makes one record.

import { ApiError } from "@app/shared";

/**
 * Whether a create was refused because a record with its id is already there: the server's 409 `exists`.
 *
 * @param error - What the create rejected with.
 * @returns Whether it's that conflict.
 */
export function isAlreadyMade(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.code === "exists";
}

/**
 * A create whose id the editor minted once, as saved when the server already has that id.
 *
 * Each press of Save builds its body anew, so each try carries a new Idempotency-Key and the server can't replay an
 * earlier try whose answer was lost: it finds the id taken and answers 409 `exists`. Only an earlier try of the same
 * editor could have used the id, so that answer means the record was made. NOTE: a draft changed between the tries
 * keeps what the try that landed sent; opening the record again shows it.
 *
 * @param request - The create, sent.
 * @returns The record as the server answered it, or null when an earlier try had already made it.
 * @throws Whatever else the request rejects with.
 */
export async function createOnce<Made>(request: Promise<Made>): Promise<Made | null> {
  try {
    return await request;
  } catch (error) {
    if (isAlreadyMade(error)) return null;
    throw error;
  }
}
