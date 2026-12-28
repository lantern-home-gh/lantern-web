// sign-in.ts: signing in from /login through Better Auth's browser client, with every way it can fail as one of the
// form's messages.

import { authClient } from "@/lib/auth-client";

/** Why the last attempt failed, mapped from the response status so the message never echoes the server's text. */
export type Failure = "invalid" | "expired" | "rateLimited" | "unavailable";

/**
 * Signs in through Better Auth's client, whatever happens: a refused attempt as its failure, and a request that never
 * got an answer (offline, a dropped connection) as `unavailable`, since the client throws then rather than answering.
 *
 * @param email - The email, trimmed.
 * @param password - The password, as typed.
 * @returns The signed-in user's id, or why it failed.
 *
 * Network calls: POST /api/auth/sign-in/email.
 */
export async function signInAs(
  email: string,
  password: string,
): Promise<
  | { readonly kind: "signedIn"; readonly userId: string }
  | { readonly kind: "failed"; readonly failure: Failure }
> {
  try {
    const { data, error } = await authClient().signIn.email({ email, password });
    if (error) {
      // A password the operator's CLI generated works for a day (#909); the server says so only to someone who knew it.
      const failure: Failure =
        error.code === "PASSWORD_EXPIRED"
          ? "expired"
          : error.status === 401 || error.status === 400
            ? "invalid"
            : error.status === 429
              ? "rateLimited"
              : "unavailable";
      return { kind: "failed", failure };
    }
    return { kind: "signedIn", userId: data.user.id };
  } catch {
    return { kind: "failed", failure: "unavailable" };
  }
}
