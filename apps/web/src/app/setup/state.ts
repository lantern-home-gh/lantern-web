// state.ts: the setup wizard's form state, its per-step validation, and the request it becomes.

// Validation mirrors the shared request schema field by field so the wizard can point at the field, with a message key
// the screen translates; the API validates again regardless.

import {
  PASSWORD_LENGTH,
  SETUP_MEMBERS_MAX,
  isLocale,
  isSingleEmoji,
  isTimeZone,
  pinSchema,
  type MemberColor,
  type MemberRole,
  type ReportsStep,
  type SetupRequestBody,
} from "@app/shared";
import * as z from "zod";

/** The wizard's steps, in order. `done` is shown after the request succeeds. */
export const STEPS = ["household", "location", "admin", "members", "reports", "review"] as const;
export type Step = (typeof STEPS)[number] | "done";

/**
 * The steps this install shows: every one, but Usage and error reports only where reports go somewhere (TEL-1).
 *
 * @param reports - How the server offers the setting.
 * @returns The steps, in order.
 */
export function stepsFor(reports: ReportsStep): readonly (typeof STEPS)[number][] {
  return reports === "hidden" ? STEPS.filter((step) => step !== "reports") : STEPS;
}

/** A member as typed into the form: every field a string, so inputs stay controlled. */
export interface MemberDraft {
  /** Stable across re-renders, for keys and labels; never sent. */
  readonly key: number;
  readonly name: string;
  readonly color: MemberColor;
  readonly avatarEmoji: string;
  readonly birthday: string;
  readonly role: Exclude<MemberRole, "admin">;
}

/** Everything the wizard collects. */
export interface WizardState {
  readonly token: string;
  readonly household: {
    readonly name: string;
    readonly timezone: string;
    readonly locale: string;
    readonly timeFormat: "h12" | "h24";
    readonly weekStart: number;
    readonly units: "metric" | "imperial";
  };
  readonly location: { readonly label: string; readonly lat: string; readonly lon: string };
  readonly admin: {
    readonly name: string;
    readonly color: MemberColor;
    readonly avatarEmoji: string;
    readonly birthday: string;
    readonly email: string;
    readonly password: string;
    readonly pin: string;
  };
  readonly members: readonly MemberDraft[];
  /** Send usage and error reports (TEL-1), on to start with; sent only where the step asks. */
  readonly reports: boolean;
}

/** Why a field is invalid; keys under `setup.errors` in the messages. */
export type ErrorKey =
  | "required"
  | "timezone"
  | "locale"
  | "emoji"
  | "birthday"
  | "email"
  | "emailTaken"
  | "password"
  | "commonPassword"
  | "pin"
  | "coordinates"
  | "token";

/** Field errors, keyed by a path such as `household.name` or `members.2.name`. */
export type FieldErrors = Readonly<Record<string, ErrorKey>>;

const emailSchema = z.email();
const dateSchema = z.iso.date();

/**
 * Validates one step.
 *
 * @param step - The step whose fields to check.
 * @param state - The whole form.
 * @param today - Today's date in the household's zone (`YYYY-MM-DD`), the latest birthday allowed. The Family editor
 *   refuses a later one, so a future birthday let through here would block every later save of that member.
 * @returns The errors, empty when the step is complete.
 */
export function validateStep(step: Step, state: WizardState, today: string): FieldErrors {
  const errors: Record<string, ErrorKey> = {};
  switch (step) {
    case "household":
      if (state.token.trim() === "") errors.token = "required";
      if (state.household.name.trim() === "") errors["household.name"] = "required";
      if (!isTimeZone(state.household.timezone)) errors["household.timezone"] = "timezone";
      if (!isLocale(state.household.locale.trim())) errors["household.locale"] = "locale";
      break;
    case "location": {
      const { label, lat, lon } = state.location;
      if (label.trim() === "" && lat.trim() === "" && lon.trim() === "") break;
      if (label.trim() === "") errors["location.label"] = "required";
      if (!inRange(lat, 90)) errors["location.lat"] = "coordinates";
      if (!inRange(lon, 180)) errors["location.lon"] = "coordinates";
      break;
    }
    case "admin":
      Object.assign(errors, personErrors("admin", state.admin, today));
      if (!emailSchema.safeParse(state.admin.email.trim()).success) errors["admin.email"] = "email";
      if (
        state.admin.password.length < PASSWORD_LENGTH.min ||
        state.admin.password.length > PASSWORD_LENGTH.max
      ) {
        errors["admin.password"] = "password";
      }
      if (!pinSchema.safeParse(state.admin.pin).success) errors["admin.pin"] = "pin";
      break;
    case "members":
      state.members.forEach((member, index) => {
        Object.assign(errors, personErrors(`members.${String(index)}`, member, today));
      });
      break;
    case "reports":
    case "review":
    case "done":
      break;
  }
  return errors;
}

/**
 * The fields a member and the admin share.
 *
 * @param prefix - The error path prefix.
 * @param person - As typed.
 * @param person.name - Required.
 * @param person.avatarEmoji - Empty or one emoji.
 * @param person.birthday - Empty, or a full ISO date no later than today.
 * @param today - Today's date in the household's zone.
 * @returns Their errors.
 */
function personErrors(
  prefix: string,
  person: { name: string; avatarEmoji: string; birthday: string },
  today: string,
): Record<string, ErrorKey> {
  const errors: Record<string, ErrorKey> = {};
  if (person.name.trim() === "") errors[`${prefix}.name`] = "required";
  if (person.avatarEmoji !== "" && !isSingleEmoji(person.avatarEmoji)) {
    errors[`${prefix}.avatarEmoji`] = "emoji";
  }
  // ISO dates compare as strings, so a birthday later than today sorts after it.
  if (
    person.birthday !== "" &&
    (!dateSchema.safeParse(person.birthday).success || person.birthday > today)
  ) {
    errors[`${prefix}.birthday`] = "birthday";
  }
  return errors;
}

/**
 * Whether the members step may offer another member: POST /setup takes at most {@link SETUP_MEMBERS_MAX}, so the step
 * stops there rather than letting Create household fail with a generic error.
 *
 * @param members - The members typed in so far.
 * @returns True while there is room for one more.
 */
export function canAddMember(members: readonly MemberDraft[]): boolean {
  return members.length < SETUP_MEMBERS_MAX;
}

/**
 * Whether a typed coordinate is a number within ±limit.
 *
 * @param text - What was typed.
 * @param limit - 90 for latitude, 180 for longitude.
 * @returns True when it parses and is in range.
 */
function inRange(text: string, limit: number): boolean {
  if (text.trim() === "") return false;
  const value = Number(text);
  return Number.isFinite(value) && Math.abs(value) <= limit;
}

/**
 * The request body for POST /setup.
 *
 * @param state - A form every step of which validated.
 * @param reports - How the server offered the reports setting; its answer is sent only when the step asked.
 * @returns The JSON to send; empty optional fields are left out.
 */
export function toSetupRequest(
  state: WizardState,
  reports: ReportsStep = "hidden",
): SetupRequestBody {
  const { label, lat, lon } = state.location;
  return {
    token: state.token.trim(),
    household: {
      name: state.household.name.trim(),
      timezone: state.household.timezone,
      locale: state.household.locale.trim(),
      timeFormat: state.household.timeFormat,
      weekStart: state.household.weekStart,
      units: state.household.units,
      ...(label.trim() === ""
        ? {}
        : { location: { label: label.trim(), lat: Number(lat), lon: Number(lon) } }),
    },
    admin: {
      name: state.admin.name.trim(),
      color: state.admin.color,
      ...(state.admin.avatarEmoji === "" ? {} : { avatarEmoji: state.admin.avatarEmoji }),
      ...(state.admin.birthday === "" ? {} : { birthday: state.admin.birthday }),
      email: state.admin.email.trim(),
      password: state.admin.password,
      pin: state.admin.pin,
    },
    members: state.members.map((member) => ({
      name: member.name.trim(),
      color: member.color,
      role: member.role,
      ...(member.avatarEmoji === "" ? {} : { avatarEmoji: member.avatarEmoji }),
      ...(member.birthday === "" ? {} : { birthday: member.birthday }),
    })),
    // Only an answer the step asked for: on the free plan, or with nowhere to send, the household stays unanswered.
    ...(reports === "ask" ? { reports: state.reports } : {}),
  };
}

/**
 * Whether the household step asks for the setup token. Not when the setup link handed it over (a hosted household's
 * account page does), unless the server refused that one, so a family never meets a key they were never given.
 *
 * @param handedOver - Whether the address's fragment carried a token.
 * @param refused - Whether the server refused the token.
 * @returns Whether to show the field.
 */
export function asksForToken(handedOver: boolean, refused: boolean): boolean {
  return !handedOver || refused;
}

/**
 * The setup token a hosted household's control plane passes in the address's fragment (`/setup#token=…`, HOST-2). A
 * fragment never reaches the server, so the token stays out of its logs and any proxy's.
 *
 * @param hash - The address's fragment, with its `#`.
 * @returns The token, or an empty string for none.
 */
export function tokenFromHash(hash: string): string {
  return handoverFromHash(hash).token;
}

/** What a hosted household's setup link hands over in its fragment. */
export interface SetupHandover {
  /** The setup token, or empty. */
  readonly token: string;
  /** The owner's name from their Lantern Home account, or empty. */
  readonly name: string;
  /** The owner's email from their Lantern Home account, or empty. */
  readonly email: string;
}

/**
 * What the setup link's fragment carries: `#token=…&name=…&email=…`, from the control plane's account page. The owner
 * already gave Lantern Home their name and email, so the admin step starts with them filled in. A fragment never
 * reaches a server, so none of this lands in a log.
 *
 * @param hash - The address's fragment, with its `#`.
 * @returns The token, name, and email, each empty when absent; a name over 80 characters or an email that isn't one
 *   is left out rather than trusted.
 */
export function handoverFromHash(hash: string): SetupHandover {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const name = params.get("name")?.trim() ?? "";
  const email = params.get("email")?.trim() ?? "";
  return {
    token: params.get("token")?.trim() ?? "",
    name: name.length <= 80 ? name : "",
    email: z.email().safeParse(email).success ? email : "",
  };
}
