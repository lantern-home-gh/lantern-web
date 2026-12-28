// links.ts: linked households' wire contract: an invitation's code, accepting one, a link as Settings shows it, and
// what two households send each other while linking.

import * as z from "zod";
import { instantSchema } from "../temporal";

/** What an invitation's code starts with, so a pasted code is told from anything else. */
export const LINK_CODE_PREFIX = "lantern-link:";

/**
 * What an invitation's code holds, as base64url JSON after {@link LINK_CODE_PREFIX}: the inviting household's address
 * and name, the invitation, and its secret.
 */
export const linkCodeSchema = z.object({
  /** The inviting household's address. */
  a: z.url({ protocol: /^https?$/ }),
  /** Its name, for the accepting admin to check before linking; absent from codes made before it was added. */
  n: z.string().max(120).optional(),
  /** The invitation's id. */
  i: z.uuid(),
  /** Its secret. */
  s: z.string().min(1).max(200),
});

export type LinkCode = z.infer<typeof linkCodeSchema>;

/**
 * An invitation's code read back: in the browser, to show whose household it is before linking, and on the server, to
 * accept it.
 *
 * @param code - As pasted.
 * @returns What it holds, or null for anything that isn't a code.
 */
export function readLinkCode(code: string): LinkCode | null {
  const text = code.trim();
  if (!text.startsWith(LINK_CODE_PREFIX)) return null;
  try {
    // base64url without padding, which atob's forgiving decode accepts once the two characters are swapped back.
    const base64 = text.slice(LINK_CODE_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const parsed = linkCodeSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Response of POST /links/invitations: the code to give the other household, and when it stops working. */
export const linkInvitationResponseSchema = z.object({
  code: z.string(),
  expiresAt: instantSchema,
});

/** Body of POST /links: the other household's code, pasted. */
export const linkAcceptSchema = z.object({ code: z.string().trim().min(1).max(4096) });

export type LinkAccept = z.infer<typeof linkAcceptSchema>;

/** A calendar or album the other household shares here, as this household keeps it. */
const receivedSchema = z.object({ id: z.uuid(), name: z.string() });

/** A link as Settings shows it. */
export const linkSchema = z.object({
  id: z.uuid(),
  peerName: z.string(),
  peerAddress: z.string(),
  /** This household's local calendars it shares with the other. */
  sharedCalendarIds: z.array(z.uuid()),
  /** This household's Immich albums it shares with the other. */
  sharedAlbumIds: z.array(z.uuid()),
  /** What the other household shares here: the calendars and albums kept of it, by name. */
  received: z.object({
    calendars: z.array(receivedSchema),
    albums: z.array(receivedSchema),
  }),
  /** When the other household was last heard from; null until it is. */
  lastContactAt: instantSchema.nullable(),
  /** Why pushes to it are failing, while one is; null otherwise. */
  errorCode: z.enum(["link_unreachable"]).nullable(),
  /**
   * True once this household's signing key was replaced after a restore under another APP_SECRET_KEY (#1938): the
   * other household holds the old key, so nothing goes to it until both sides unlink and link again. False from a
   * server from before it.
   */
  relinkNeeded: z.boolean().default(false),
  createdAt: instantSchema,
});

export type LinkView = z.infer<typeof linkSchema>;

/** Response of GET /links. */
export const linksResponseSchema = z.object({ links: z.array(linkSchema) });

/** Response of POST /links. */
export const linkResponseSchema = z.object({ link: linkSchema });

/** Path parameters of /links/:id. */
export const linkParamsSchema = z.object({ id: z.uuid() });

/** A household's side of a link, as each tells the other while linking. */
const sideSchema = z.object({
  /** Its id for the link, which the other names in every request it sends. */
  linkId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  /** Its Ed25519 public key, raw and base64url. */
  publicKey: z.string().regex(/^[\w-]{43}$/),
});

/**
 * Body of POST /links/accept, which the accepting household sends the inviting one: the invitation and its secret,
 * and the accepting side's address and its side of the link.
 */
export const linkHandshakeSchema = sideSchema.extend({
  invitationId: z.uuid(),
  secret: z.string().min(1).max(200),
  address: z.url({ protocol: /^https?$/ }).max(2048),
});

export type LinkHandshake = z.infer<typeof linkHandshakeSchema>;

/** Response of POST /links/accept: the inviting side of the link. */
export const linkHandshakeAnswerSchema = sideSchema;

export type LinkHandshakeAnswer = z.infer<typeof linkHandshakeAnswerSchema>;
