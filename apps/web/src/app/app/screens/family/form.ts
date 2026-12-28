// form.ts: the member editor's draft, its validation, and the request bodies it becomes. Validation mirrors the
// shared schemas so a mistake is shown next to its field before anything is sent.

import {
  isSingleEmoji,
  memberNameSchema,
  type Member,
  type MemberColor,
  type MemberRole,
  type MemberUpdateBody,
  type NewMemberBody,
} from "@app/shared";
import * as z from "zod";
import type { ErrorKey } from "@/app/setup/state";

/** What the editor holds while a member is typed in; strings as the inputs give them. */
export interface MemberForm {
  readonly name: string;
  readonly color: MemberColor;
  readonly avatarEmoji: string;
  readonly birthday: string;
  readonly role: MemberRole;
}

/** Errors by field, with the setup wizard's keys so `PersonFields` shows the same messages. */
export type MemberFormErrors = Readonly<
  Partial<Record<"name" | "avatarEmoji" | "birthday", ErrorKey>>
>;

const dateSchema = z.iso.date();

/**
 * A blank draft for a new member.
 *
 * @param color - The colour to start with, from {@link nextColor}.
 * @returns The draft: a child, no emoji, no birthday.
 */
export function emptyMemberForm(color: MemberColor): MemberForm {
  return { name: "", color, avatarEmoji: "", birthday: "", role: "child" };
}

/**
 * The draft for an existing member.
 *
 * @param member - The member.
 * @returns The draft, with the birthday as an ISO date string.
 */
export function memberFormFrom(member: Member): MemberForm {
  return {
    name: member.name,
    color: member.color,
    avatarEmoji: member.avatarEmoji ?? "",
    birthday: member.birthday?.toString() ?? "",
    role: member.role,
  };
}

/**
 * Checks the draft.
 *
 * @param form - The draft.
 * @param today - Today's date in the household's zone, the latest birthday allowed.
 * @returns The errors; empty when the draft can be sent.
 */
export function validateMemberForm(form: MemberForm, today: string): MemberFormErrors {
  const errors: Partial<Record<"name" | "avatarEmoji" | "birthday", ErrorKey>> = {};
  if (!memberNameSchema.safeParse(form.name).success) errors.name = "required";
  if (form.avatarEmoji !== "" && !isSingleEmoji(form.avatarEmoji)) errors.avatarEmoji = "emoji";
  if (
    form.birthday !== "" &&
    (!dateSchema.safeParse(form.birthday).success || form.birthday > today)
  ) {
    errors.birthday = "birthday";
  }
  return errors;
}

/**
 * The body of POST /members for a valid draft.
 *
 * @param form - The draft.
 * @returns The body; empty emoji and birthday are left out.
 */
export function toNewMemberBody(form: MemberForm): NewMemberBody {
  return {
    name: form.name.trim(),
    color: form.color,
    role: form.role,
    ...(form.avatarEmoji === "" ? {} : { avatarEmoji: form.avatarEmoji }),
    ...(form.birthday === "" ? {} : { birthday: form.birthday }),
  };
}

/**
 * The body of PATCH /members/:id: only what differs from the member.
 *
 * @param form - The draft.
 * @param member - The member as loaded.
 * @returns The changed fields; `null` clears the emoji or the birthday.
 */
export function toMemberUpdateBody(form: MemberForm, member: Member): MemberUpdateBody {
  const current = memberFormFrom(member);
  const body: { -readonly [K in keyof MemberUpdateBody]: MemberUpdateBody[K] } = {};
  const name = form.name.trim();
  if (name !== current.name) body.name = name;
  if (form.color !== current.color) body.color = form.color;
  if (form.role !== current.role) body.role = form.role;
  if (form.avatarEmoji !== current.avatarEmoji) {
    body.avatarEmoji = form.avatarEmoji === "" ? null : form.avatarEmoji;
  }
  if (form.birthday !== current.birthday) {
    body.birthday = form.birthday === "" ? null : form.birthday;
  }
  return body;
}

/**
 * The first palette colour no member has yet, in the order the wizard also uses.
 *
 * @param members - The members.
 * @returns A colour; `slate` when all twelve are taken.
 */
export function nextColor(members: readonly Pick<Member, "color">[]): MemberColor {
  const used = new Set(members.map((member) => member.color));
  const order: MemberColor[] = [
    "coral",
    "sky",
    "mint",
    "sunflower",
    "lavender",
    "tangerine",
    "teal",
    "rose",
    "lime",
    "periwinkle",
    "orchid",
    "slate",
  ];
  return order.find((color) => !used.has(color)) ?? "slate";
}
