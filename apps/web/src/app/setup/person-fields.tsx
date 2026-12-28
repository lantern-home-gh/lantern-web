// person-fields.tsx: the fields the admin and every other member share in the setup wizard: name, colour, emoji
// avatar, and birthday, with a live avatar preview.
"use client";

import type { MemberColor } from "@app/shared";
import { useTranslations } from "next-intl";
import { ColorPicker } from "@/components/color-picker";
import { MemberAvatar } from "@/components/member-avatar";
import { TextField } from "@/components/text-field";
import type { ErrorKey } from "./state";

/** The shared fields' values. */
export interface Person {
  readonly name: string;
  readonly color: MemberColor;
  readonly avatarEmoji: string;
  readonly birthday: string;
}

export interface PersonFieldsProps {
  readonly value: Person;
  readonly onChange: (value: Person) => void;
  /** Errors for this person, keyed by field (`name`, `avatarEmoji`, `birthday`). */
  readonly errors: Readonly<Partial<Record<keyof Person, ErrorKey>>>;
  /** The latest birthday allowed: today in the household's zone. */
  readonly maxBirthday: string;
  /** Suffix for field labels when several people are on one screen, such as a member's number. */
  readonly labelSuffix?: string;
}

/** Name, colour, emoji, and birthday, with the avatar as it will look. */
export function PersonFields({
  value,
  onChange,
  errors,
  maxBirthday,
  labelSuffix,
}: PersonFieldsProps) {
  const t = useTranslations("setup");
  const suffix = labelSuffix === undefined ? "" : ` (${labelSuffix})`;
  const message = (key: ErrorKey | undefined) =>
    key === undefined ? undefined : t(`errors.${key}`);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end gap-4">
        <MemberAvatar
          name={value.name === "" ? "?" : value.name}
          color={value.color}
          emoji={value.avatarEmoji === "" ? null : value.avatarEmoji}
          size="lg"
          className="shrink-0"
        />
        <TextField
          label={`${t("fields.name")}${suffix}`}
          name="name"
          autoComplete="off"
          required
          value={value.name}
          error={message(errors.name)}
          onChange={(event) => {
            onChange({ ...value, name: event.target.value });
          }}
        />
      </div>
      <ColorPicker
        label={`${t("fields.color")}${suffix}`}
        value={value.color}
        colorName={(color) => t(`colors.${color}`)}
        onValueChange={(color) => {
          onChange({ ...value, color });
        }}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        <TextField
          label={`${t("fields.emoji")}${suffix}`}
          description={t("fields.emojiHelp")}
          name="avatarEmoji"
          autoComplete="off"
          value={value.avatarEmoji}
          error={message(errors.avatarEmoji)}
          onChange={(event) => {
            onChange({ ...value, avatarEmoji: event.target.value });
          }}
        />
        <TextField
          label={`${t("fields.birthday")}${suffix}`}
          description={t("fields.birthdayHelp")}
          name="birthday"
          type="date"
          max={maxBirthday}
          value={value.birthday}
          error={message(errors.birthday)}
          onChange={(event) => {
            onChange({ ...value, birthday: event.target.value });
          }}
        />
      </div>
    </div>
  );
}
