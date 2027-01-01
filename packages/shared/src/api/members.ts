// members.ts: members on the wire: roles, colours, PINs, avatars, the member shape every endpoint returns, and the
// bodies of the /members endpoints.

import * as z from "zod";
import { PASSWORD_LENGTH } from "../constants";
import { MEMBER_COLORS } from "../design-tokens";
import { plainDateSchema } from "../temporal";

/** The roles in SPEC Section 7's permission matrix. */
export const memberRoleSchema = z.enum(["admin", "adult", "child", "contributor"]);

/** One of the 12 palette entries (SPEC Section 8.12). */
export const memberColorSchema = z.enum(MEMBER_COLORS);

/** A PIN for the parental lock (DSP-4): 4 to 6 digits, entered on a touch keypad. */
export const pinSchema = z.string().regex(/^\d{4,6}$/, "A PIN is 4 to 6 digits");

// One user-perceived character that is a pictograph or a flag (two regional indicators, which Unicode doesn't class as
// pictographic), so "🧑‍🚀" and "🇬🇧" (several code points each) pass and "ab" or "a" doesn't.
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * Whether a string is exactly one emoji.
 *
 * @param text - The candidate.
 * @returns True for a single grapheme cluster that contains a pictographic character.
 */
export function isSingleEmoji(text: string): boolean {
  const graphemes = [...segmenter.segment(text)];
  return graphemes.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(text);
}

/** A member's avatar: exactly one emoji. */
export const avatarEmojiSchema = z.string().max(32).refine(isSingleEmoji, {
  message: "An avatar is a single emoji",
});

/** A member's display name. */
export const memberNameSchema = z.string().trim().min(1).max(60);

/** Lantern's built-in buddy avatars (THM-3): original drawings, no licensed characters. */
export const BUDDIES = [
  "fox",
  "cat",
  "bear",
  "bunny",
  "owl",
  "panda",
  "frog",
  "penguin",
  "lion",
  "mouse",
  "robot",
  "dino",
] as const;

export const buddySchema = z.enum(BUDDIES);

export type Buddy = z.infer<typeof buddySchema>;

/**
 * A member as the API returns them. `birthday` decodes to a `Temporal.PlainDate`. `email` is the member's login, or
 * `null` without one; `hasPin` says whether a PIN is set, never what it is.
 */
export const memberSchema = z.object({
  id: z.uuid(),
  name: memberNameSchema,
  color: memberColorSchema,
  avatarEmoji: avatarEmojiSchema.nullable(),
  role: memberRoleSchema,
  birthday: plainDateSchema.nullable(),
  sortOrder: z.int(),
  active: z.boolean(),
  email: z.email().nullable(),
  hasPin: z.boolean(),
  /**
   * A photo avatar (PHO-1): a picture, shown before the emoji or initial, and its thumbnail's address, null while
   * Immich doesn't have the photo. Missing from answers stored before pictures, which read as none.
   */
  avatarPhotoId: z.uuid().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  /** Their buddy avatar (THM-3), shown after a photo; missing from answers stored before buddies, read as none. */
  buddyId: buddySchema.nullable().optional(),
});

/**
 * A member to create, at setup or by an admin (POST /members): no login yet, and no PIN; both are set afterwards
 * (MEM-2).
 */
export const newMemberSchema = z.object({
  name: memberNameSchema,
  color: memberColorSchema,
  avatarEmoji: avatarEmojiSchema.optional(),
  role: memberRoleSchema,
  birthday: plainDateSchema.optional(),
});

/**
 * Body of PATCH /members/:id: the fields to change. `null` clears the avatar or the birthday; `active: false`
 * deactivates like DELETE does, and `active: true` brings a member back.
 */
export const memberUpdateSchema = z
  .object({
    name: memberNameSchema,
    color: memberColorSchema,
    avatarEmoji: avatarEmojiSchema.nullable(),
    role: memberRoleSchema,
    birthday: plainDateSchema.nullable(),
    sortOrder: z.int().min(0).max(1000),
    active: z.boolean(),
    /** A library photo, which Lantern copies as its own, or the picture it already has; null for none (PHO-1). */
    avatarPhotoId: z.uuid().nullable(),
    /** A buddy avatar from the built-in set, or null for none (THM-3). */
    buddyId: buddySchema.nullable(),
  })
  .partial();

/** Body of PUT /me/buddy: the signed-in member's own buddy, or null for none (THM-3). */
export const ownBuddySchema = z.object({ buddyId: buddySchema.nullable() });

export type OwnBuddy = z.infer<typeof ownBuddySchema>;

/**
 * Body of PUT /me/avatar: the signed-in member's own photo avatar, a picture they uploaded (POST /pictures) or a library
 * photo, which Lantern copies as its own; null for none (PHO-1).
 */
export const ownAvatarSchema = z.object({ photoId: z.uuid().nullable() });

export type OwnAvatar = z.infer<typeof ownAvatarSchema>;

/** Body of PUT /me/password: the signed-in person's current password, and the new one, as typed (never trimmed). */
export const ownPasswordSchema = z.object({
  currentPassword: z.string().min(1).max(PASSWORD_LENGTH.max),
  newPassword: z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max),
  /** This browser's push subscription, which keeps its notifications while the person's other browsers lose theirs. */
  pushEndpoint: z.url().max(2048).optional(),
});

export type OwnPassword = z.infer<typeof ownPasswordSchema>;

/** Query of GET /members: `active=true` for the people on the display, `active=false` for the deactivated ones. */
export const membersQuerySchema = z.object({
  active: z.stringbool().optional(),
});

/** Response of GET /members: in display order. */
export const membersResponseSchema = z.array(memberSchema);

/** Params of every /members/:id route. */
export const memberParamsSchema = z.object({ id: z.uuid() });

/** Body of PUT /members/:id/pin. */
export const memberPinRequestSchema = z.object({ pin: pinSchema });

/** Body of PUT /members/:id/login: the email and the (initial or new) password an admin gives a member. */
export const memberLoginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max),
});

export type MemberRole = z.infer<typeof memberRoleSchema>;
/** The bodies as JSON, before decoding: dates are strings. What a client sends. */
export type NewMemberBody = z.input<typeof newMemberSchema>;
export type MemberUpdateBody = z.input<typeof memberUpdateSchema>;
export type Member = z.infer<typeof memberSchema>;
export type NewMember = z.infer<typeof newMemberSchema>;
export type MemberUpdate = z.infer<typeof memberUpdateSchema>;
export type MembersQuery = z.infer<typeof membersQuerySchema>;
export type MemberPinRequest = z.infer<typeof memberPinRequestSchema>;
export type MemberLoginRequest = z.infer<typeof memberLoginRequestSchema>;
