// setup.ts: first-run setup: GET /api/v1/setup/status, POST /api/v1/setup/check, and POST /api/v1/setup.

import * as z from "zod";
import { PASSWORD_LENGTH } from "../constants";
import { localeSchema, timeZoneSchema } from "../intl";
import { plainDateSchema } from "../temporal";
import { householdLocationSchema, householdSchema } from "./household";
import { accountUserSchema } from "./me";
import {
  avatarEmojiSchema,
  memberColorSchema,
  memberNameSchema,
  memberSchema,
  newMemberSchema,
  pinSchema,
} from "./members";

/** Response of GET /setup/status. `tokenSource` tells the wizard where to send people for the token. */
export const setupStatusSchema = z.object({
  complete: z.boolean(),
  /** `env`: the operator set `APP_SETUP_TOKEN`. `log`: a generated token, in the web container's log. */
  tokenSource: z.enum(["env", "log"]),
});

const setupTokenSchema = z.string().min(1).max(200);
const setupPasswordSchema = z.string().min(PASSWORD_LENGTH.min).max(PASSWORD_LENGTH.max);

/**
 * Body of POST /setup/check: the token, and the admin's password once the wizard has it, so each is checked on the step
 * where it was typed rather than only by POST /setup at the end.
 */
export const setupCheckSchema = z.object({
  token: setupTokenSchema,
  password: setupPasswordSchema.optional(),
});

/** The most members POST /setup takes besides the admin; more are added later from Settings → Family. */
export const SETUP_MEMBERS_MAX = 20;

/** Body of POST /setup: the token, the household, the first admin with their login and PIN, and the other members. */
export const setupRequestSchema = z.object({
  token: setupTokenSchema,
  household: z.object({
    name: z.string().trim().min(1).max(80),
    timezone: timeZoneSchema,
    locale: localeSchema,
    timeFormat: z.enum(["h12", "h24"]).default("h12"),
    weekStart: z.int().min(0).max(6).default(0),
    units: z.enum(["metric", "imperial"]).default("metric"),
    location: householdLocationSchema.optional(),
  }),
  admin: z.object({
    name: memberNameSchema,
    color: memberColorSchema,
    avatarEmoji: avatarEmojiSchema.optional(),
    birthday: plainDateSchema.optional(),
    email: z.email(),
    password: setupPasswordSchema,
    pin: pinSchema,
  }),
  members: z.array(newMemberSchema).max(SETUP_MEMBERS_MAX).default([]),
  /**
   * The setup step's answer to Send usage and error reports (TEL-1): left out where the step isn't shown (no
   * `APP_TELEMETRY_URL`, or the free plan), which leaves the household unanswered.
   */
  reports: z.boolean().optional(),
});

/** Response of POST /setup (201): what was created. The response also sets the admin's session cookie. */
export const setupResponseSchema = z.object({
  household: householdSchema,
  member: memberSchema,
  user: accountUserSchema,
});

export type SetupStatus = z.infer<typeof setupStatusSchema>;
export type SetupCheck = z.infer<typeof setupCheckSchema>;
export type SetupRequest = z.infer<typeof setupRequestSchema>;
/** The request as JSON, before decoding: dates are strings and defaults may be left out. What a client sends. */
export type SetupRequestBody = z.input<typeof setupRequestSchema>;
export type SetupResponse = z.infer<typeof setupResponseSchema>;
