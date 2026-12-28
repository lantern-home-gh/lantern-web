// habit-form.tsx: a habit's fields as its editor shows them: whose it is, title and emoji, its target per day or per
// week, the stars each count earns, and, for a stored habit, whether it's active.
"use client";

import type { Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { NumberStepper } from "@/components/number-stepper";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { MAX_HABIT_POINTS, type HabitDraft, type HabitDraftError } from "./habit-draft";

/** A dozen emoji for the usual habits, one tap each; a habit without one shows a star. */
const EMOJI = ["📚", "🎹", "🏃", "🧘", "🦷", "💧", "🥦", "✍️", "🎨", "😴", "🚲", "🙏"] as const;

export interface HabitFormProps {
  readonly draft: HabitDraft;
  readonly onChange: (draft: HabitDraft) => void;
  /** Who can have habits: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** The field the check before saving found wrong, if any. */
  readonly error: HabitDraftError | null;
  /** Whether the habit is stored, which offers pausing it. */
  readonly stored: boolean;
  /** Whether points are on; off, the stars field is left out (RWD-8). */
  readonly showPoints: boolean;
}

/**
 * The form.
 *
 * @param props - The draft, its handler, the members, the error, whether it's stored, and whether points show.
 * @param props.draft - The habit being written.
 * @param props.onChange - Called with the whole draft after each change.
 * @param props.members - Who can have habits.
 * @param props.error - The field to mark wrong.
 * @param props.stored - Whether Active shows.
 * @param props.showPoints - Whether the stars field shows.
 */
export function HabitForm({ draft, onChange, members, error, stored, showPoints }: HabitFormProps) {
  const t = useTranslations("chores.habitForm");
  const emojiId = useId();
  const periodId = useId();
  const activeId = useId();
  const set = (patch: Partial<HabitDraft>) => {
    onChange({ ...draft, ...patch });
  };
  const choices: readonly string[] =
    draft.emoji === null || (EMOJI as readonly string[]).includes(draft.emoji)
      ? EMOJI
      : [draft.emoji, ...EMOJI];
  return (
    <div className="flex flex-col gap-5">
      <SelectField
        label={t("who")}
        value={draft.memberId}
        error={error === "member" ? t("errors.member") : undefined}
        options={[
          { value: "", label: t("pickMember") },
          ...members.map((member) => ({ value: member.id, label: member.name })),
        ]}
        onValueChange={(memberId) => {
          set({ memberId });
        }}
      />
      <div className="flex flex-col gap-2">
        <TextField
          label={t("title")}
          value={draft.title}
          autoComplete="off"
          error={error === "title" ? t("errors.title") : undefined}
          onChange={(event) => {
            set({ title: event.target.value });
          }}
        />
        <p id={emojiId} className="text-body font-medium">
          {t("emoji")}
        </p>
        <ToggleGroup
          variant="outline"
          aria-labelledby={emojiId}
          className="flex-wrap"
          value={draft.emoji === null ? [] : [draft.emoji]}
          onValueChange={(values: unknown[]) => {
            // A tap on the pressed one clears it.
            set({ emoji: choices.find((value) => value === values[0]) ?? null });
          }}
        >
          {choices.map((value) => (
            <ToggleGroupItem key={value} value={value} aria-label={value}>
              {value}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-28">
          <TextField
            label={t("target")}
            inputMode="numeric"
            value={draft.target}
            error={error === "target" ? t("errors.target") : undefined}
            onChange={(event) => {
              set({ target: event.target.value });
            }}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span id={periodId} className="sr-only">
            {t("period")}
          </span>
          <ToggleGroup
            variant="outline"
            aria-labelledby={periodId}
            value={[draft.period]}
            onValueChange={(values: unknown[]) => {
              if (values[0] === "day" || values[0] === "week") set({ period: values[0] });
            }}
          >
            <ToggleGroupItem value="day">{t("perDay")}</ToggleGroupItem>
            <ToggleGroupItem value="week">{t("perWeek")}</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>
      {showPoints && (
        <div className="flex flex-col gap-1">
          <NumberStepper
            value={draft.points}
            onChange={(points) => {
              set({ points });
            }}
            min={0}
            max={MAX_HABIT_POINTS}
            label={t("stars")}
            valueText={t("starCount", { count: draft.points })}
            fewerLabel={t("fewerStars")}
            moreLabel={t("moreStars")}
          />
          <p className="text-caption text-text-muted">{t("starsHint")}</p>
        </div>
      )}
      {stored && (
        <div className="flex items-center gap-3 rounded-card bg-surface-muted px-3.5 py-3">
          <span className="flex flex-1 flex-col">
            <span id={activeId} className="text-body font-semibold">
              {t("active")}
            </span>
            <span className="text-caption text-text-muted">{t("activeHint")}</span>
          </span>
          <Switch
            aria-labelledby={activeId}
            checked={draft.active}
            onCheckedChange={(active) => {
              set({ active });
            }}
          />
        </div>
      )}
    </div>
  );
}
