// send.ts: a signed request to a linked household, a JSON POST or a GET, signed with this household's link key and sent
// through the SSRF guard, since the peer's address is another household's; and what a share's push records on the link.

import type { webcrypto } from "node:crypto";
import { nowInstant, problemSchema, type Temporal } from "@app/shared";
import { publishChange } from "../changes/notify";
import type { Db, Tx } from "../db";
import { fromInstant } from "../db/dates";
import { allowedPrivateHosts, createGuardedFetch } from "../net/guarded-fetch";
import { readCappedBytes } from "../net/read-body";
import { linkPrivateKey, type LinkKeyDeps } from "./keys";
import { signRequest } from "./signing";

/** What sending needs, and what tests replace. */
export interface LinkSendDeps extends LinkKeyDeps {
  /** The guarded fetch by default, private hosts allowed only as APP_ALLOW_PRIVATE_FETCH lists. */
  readonly fetch?: typeof fetch;
  /** The run's time, for what a run records and decides; never what a request is signed with. */
  readonly now?: Temporal.Instant;
  /** What a request is signed with, read as it's sent; the clock by default, replaced only by tests. */
  readonly signingClock?: () => Temporal.Instant;
}

/** How long a peer may take to answer. */
const TIMEOUT_MS = 15_000;

/**
 * The time a request is signed with: read as it's sent, not the run's start. A worker run sending many requests, or
 * waiting on slow photos, can last minutes, and a request signed with a time over five minutes old is refused.
 *
 * @param deps - The signing clock, or the real one.
 * @returns The time.
 */
function signingTime(deps: LinkSendDeps): Temporal.Instant {
  return (deps.signingClock ?? nowInstant)();
}

/**
 * Sends a signed POST to a linked household. The peer's address is another household's, so it goes through
 * `createGuardedFetch`, which refuses private addresses unless APP_ALLOW_PRIVATE_FETCH names the host (two households
 * on one LAN) and follows no redirect of a POST.
 *
 * @param db - The database client.
 * @param target - Where to: the peer's address, the path, the link's id as the peer knows it, and the body.
 * @param target.address - The peer's address, such as `https://lantern.example.com`.
 * @param target.path - The path, such as `/api/v1/links/ping`.
 * @param target.linkId - The link's id as the peer knows it.
 * @param target.body - What to send, as JSON.
 * @param deps - The secret, the fetch, and the signing clock.
 * @returns The peer's answer.
 * @throws TypeError from the fetch when the peer can't be reached or its address is refused.
 * Network calls: one POST to the peer.
 */
export async function sendLinked(
  db: Db,
  target: {
    readonly address: string;
    readonly path: string;
    readonly linkId: string;
    readonly body: unknown;
  },
  deps: LinkSendDeps = {},
): Promise<Response> {
  const body = new TextEncoder().encode(JSON.stringify(target.body));
  const headers = await signRequest(
    await linkPrivateKey(db, deps),
    target.linkId,
    { method: "POST", path: target.path, body },
    signingTime(deps),
  );
  const send = deps.fetch ?? createGuardedFetch({ allowHosts: allowedPrivateHosts() });
  return send(`${target.address.replace(/\/+$/, "")}${target.path}`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Accept: "application/json" },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * The code in another Lantern's own answer. A proxy in front of it answers too while it's stopped, so only this, and
 * never the status alone, says what the Lantern itself meant.
 *
 * @param answer - Its answer; its body is read.
 * @returns The problem's code, or undefined for an answer that isn't Lantern's.
 */
export async function problemCodeOf(answer: Response): Promise<string | undefined> {
  try {
    const bytes = await readCappedBytes(answer, 64 * 1024);
    return problemSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes))).data?.code;
  } catch {
    return undefined;
  }
}

/**
 * Sends a signed POST to a linked household, as {@link sendLinked} does, and says how it went. A peer that can't be
 * reached and one that refuses count alike, since the worker retries both on the same backoff. One that says it has no
 * such link is told apart, since it has already removed everything shared with it.
 *
 * @param db - The database client.
 * @param link - The link: the peer's address, and the peer's id for the link.
 * @param link.peerAddress - The peer's address.
 * @param link.peerLinkId - The link's id as the peer knows it.
 * @param path - The path, such as `/api/v1/links/calendars/remove`.
 * @param body - What to send, as JSON.
 * @param deps - The secret, the fetch, and the signing clock.
 * @returns `taken` for a 2xx, whose body is never read; `unlinked` when the peer's Lantern says it has no such link; or
 *   else `failed`.
 * Network calls: one POST to the peer.
 */
export async function postLinked(
  db: Db,
  link: { readonly peerAddress: string; readonly peerLinkId: string },
  path: string,
  body: unknown,
  deps: LinkSendDeps = {},
): Promise<"taken" | "unlinked" | "failed"> {
  try {
    const answer = await sendLinked(
      db,
      { address: link.peerAddress, path, linkId: link.peerLinkId, body },
      deps,
    );
    if (answer.ok) {
      await answer.body?.cancel().catch(() => undefined);
      return "taken";
    }
    const code = await problemCodeOf(answer);
    const isUnlinked =
      (answer.status === 401 && code === "link_unknown") ||
      (answer.status === 404 && code === "not_found");
    return isUnlinked ? "unlinked" : "failed";
  } catch {
    return "failed";
  }
}

/**
 * Records on the link what a share's push did, inside the transaction that saves the share's own state: the last
 * contact when the push went through, and a `link` notice when it went through or the share's error changed, so
 * Settings → Linked households shows the new contact or error without waiting for a refetch. A push that fails again
 * with the same error changes nothing there, so it stays quiet.
 *
 * @param tx - The transaction saving the share's state.
 * @param linkId - The link, which may have gone meanwhile (unlinked): then nothing is updated.
 * @param outcome - What happened.
 * @param outcome.ok - Whether the peer took the push.
 * @param outcome.errorChanged - Whether the share's error differs from before the push.
 * @param outcome.now - The run's time, kept as the last contact.
 * @returns Resolves once written.
 *
 * Side effects: `link.last_contact_at`; a `link` change notice.
 */
export async function recordPushOutcome(
  tx: Tx,
  linkId: string,
  outcome: { readonly ok: boolean; readonly errorChanged: boolean; readonly now: Temporal.Instant },
): Promise<void> {
  // updateMany, which a missing row doesn't fail: the link may have been unlinked while the push was on its way.
  if (outcome.ok) {
    await tx.link.updateMany({
      where: { id: linkId },
      data: { lastContactAt: fromInstant(outcome.now) },
    });
  }
  if (outcome.ok || outcome.errorChanged) await publishChange(tx, ["link"], [linkId]);
}

/**
 * Sends a signed GET to a linked household, for a picture it shares, through `createGuardedFetch` as
 * {@link sendLinked} does. No redirect is followed: one would carry the signed headers to another address, where
 * they could be replayed at the peer within the five minutes a signature lasts.
 *
 * @param key - This household's link key (`linkPrivateKey`). The caller reads it, so a key or a database that can't be
 *   read isn't taken for a peer that doesn't answer.
 * @param target - Where to: the peer's address, the path, and the link's id as the peer knows it.
 * @param target.address - The peer's address, such as `https://lantern.example.com`.
 * @param target.path - The path and query, such as `/api/v1/links/media/<id>?size=thumb`. The signature covers both.
 * @param target.linkId - The link's id as the peer knows it.
 * @param options - The fetch, the signing clock, headers that aren't signed, and the signal that ends the call.
 * @returns The peer's answer, its body unread.
 * @throws TypeError from the fetch when the peer can't be reached, its address is refused, or it redirects.
 * Network calls: one GET to the peer.
 */
export async function fetchLinked(
  key: webcrypto.CryptoKey,
  target: { readonly address: string; readonly path: string; readonly linkId: string },
  options: LinkSendDeps & {
    readonly headers?: Readonly<Record<string, string>>;
    readonly signal?: AbortSignal;
  } = {},
): Promise<Response> {
  const signed = await signRequest(
    key,
    target.linkId,
    { method: "GET", path: target.path, body: new Uint8Array() },
    signingTime(options),
  );
  const send =
    options.fetch ?? createGuardedFetch({ allowHosts: allowedPrivateHosts(), maxRedirects: 0 });
  return send(`${target.address.replace(/\/+$/, "")}${target.path}`, {
    method: "GET",
    headers: { ...options.headers, ...signed },
    signal: options.signal ?? AbortSignal.timeout(TIMEOUT_MS),
  });
}
