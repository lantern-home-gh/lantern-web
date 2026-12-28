// routine-form.tsx: a routine's fields as its editor shows them: whose it is, its name, its window, its days, its
// stars, its steps in order, each with an emoji and a picture, added, moved, and removed, and whether it's active.
"use client";

import type { Member } from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId } from "react";
import { IconButton } from "@/components/icon-button";
import { PicturePicker } from "@/components/photos/picture-picker";
import { NumberStepper } from "@/components/number-stepper";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SwitchRow } from "./chore-form";
import {
  MAX_ROUTINE_POINTS,
  MAX_STEPS,
  moveStep,
  newStep,
  type RoutineDraft,
  type RoutineDraftError,
  type StepDraft,
} from "./routine-draft";
import { weekdayName } from "./schedule-words";

/** Emoji for the usual steps of a morning or a bedtime, so a pre-reader can follow along. */
const STEP_EMOJI = [
  "👕",
  "🥣",
  "🦷",
  "🪥",
  "🎒",
  "👟",
  "🧥",
  "🛏️",
  "🚿",
  "🧴",
  "📚",
  "🧸",
] as const;

export interface RoutineFormProps {
  readonly draft: RoutineDraft;
  readonly onChange: (draft: RoutineDraft) => void;
  /** Whose it can be: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** The household's first day of the week, 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  readonly hourCycle: "h12" | "h24";
  /** The field the last attempt to save found wrong. */
  readonly error?: RoutineDraftError | null;
  /** Whether the stars show: off while the household has points switched off (RWD-8). */
  readonly showPoints?: boolean;
  /** Whether the routine is stored, which offers pausing it. */
  readonly stored?: boolean;
}

/**
 * The form. Every step has an emoji choice and a title; a step moves a place up or down, and the last one left stays,
 * so a routine always has a row to fill.
 */
export function RoutineForm({
  draft,
  onChange,
  members,
  weekStart,
  hourCycle,
  error = null,
  showPoints = true,
  stored = false,
}: RoutineFormProps) {
  const t = useTranslations("chores.routineForm");
  const locale = useLocale();
  const daysId = useId();
  const stepsId = useId();
  const set = (patch: Partial<RoutineDraft>) => {
    onChange({ ...draft, ...patch });
  };
  const setStep = (index: number, patch: Partial<StepDraft>) => {
    set({ steps: draft.steps.map((step, at) => (at === index ? { ...step, ...patch } : step)) });
  };
  // The week in the household's order, as Temporal's weekdays (Monday is 1).
  const week = Array.from({ length: 7 }, (_, index) => ((weekStart + 6 + index) % 7) + 1);
  return (
    <div className="flex flex-col gap-5">
      <SelectField
        label={t("who")}
        value={draft.memberId}
        error={error === "member" ? t("errors.member") : undefined}
        onValueChange={(memberId) => {
          set({ memberId });
        }}
        options={[
          { value: "", label: t("pickMember") },
          ...members.map((member) => ({ value: member.id, label: member.name })),
        ]}
      />
      <TextField
        label={t("name")}
        value={draft.name}
        autoComplete="off"
        error={error === "name" ? t("errors.name") : undefined}
        onChange={(event) => {
          set({ name: event.target.value });
        }}
      />
      <div className="flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <TimeField
            label={t("from")}
            value={draft.windowStart}
            onValueChange={(windowStart) => {
              set({ windowStart });
            }}
            locale={locale}
            hourCycle={hourCycle}
            pickLabel={t("pickTime")}
          />
          <TimeField
            label={t("until")}
            value={draft.windowEnd}
            onValueChange={(windowEnd) => {
              set({ windowEnd });
            }}
            locale={locale}
            hourCycle={hourCycle}
            pickLabel={t("pickTime")}
          />
        </div>
        {error === "window" && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("errors.window")}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <p id={daysId} className="text-body font-medium">
          {t("days")}
        </p>
        <ToggleGroup
          multiple
          variant="outline"
          aria-labelledby={daysId}
          value={draft.days.map(String)}
          onValueChange={(values: unknown[]) => {
            set({ days: week.filter((day) => values.includes(String(day))).sort((a, b) => a - b) });
          }}
          className="flex-wrap"
        >
          {week.map((day) => (
            <ToggleGroupItem key={day} value={String(day)} aria-label={weekdayName(day, locale)}>
              {weekdayName(day, locale, "short")}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {error === "days" && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("errors.days")}
          </p>
        )}
      </div>
      {showPoints && (
        <div className="flex items-center gap-3">
          <span className="flex flex-1 flex-col">
            <span className="text-body font-semibold">{t("stars")}</span>
            <span className="text-caption text-text-muted">{t("starsHint")}</span>
          </span>
          <NumberStepper
            value={draft.points}
            onChange={(points) => {
              set({ points });
            }}
            min={0}
            max={MAX_ROUTINE_POINTS}
            label={t("stars")}
            valueText={t("starCount", { count: draft.points })}
            fewerLabel={t("fewerStars")}
            moreLabel={t("moreStars")}
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <p id={stepsId} className="text-body font-medium">
          {t("steps")}
        </p>
        <ol aria-labelledby={stepsId} className="flex flex-col gap-2">
          {draft.steps.map((step, index) => {
            const n = index + 1;
            return (
              <li key={step.key} className="flex flex-col gap-2">
                <div className="flex items-end gap-2">
                  <div className="w-20 shrink-0">
                    <SelectField
                      label={t("stepEmoji", { n })}
                      hideLabel
                      value={step.emoji ?? ""}
                      onValueChange={(emoji) => {
                        setStep(index, { emoji: emoji === "" ? null : emoji });
                      }}
                      options={[
                        { value: "", label: t("noEmoji") },
                        ...STEP_EMOJI.map((emoji) => ({ value: emoji, label: emoji })),
                      ]}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <TextField
                      label={t("stepTitle", { n })}
                      value={step.title}
                      autoComplete="off"
                      onChange={(event) => {
                        setStep(index, { title: event.target.value });
                      }}
                    />
                  </div>
                  <IconButton
                    label={t("up", { n })}
                    variant="ghost"
                    disabled={index === 0}
                    onClick={() => {
                      set({ steps: moveStep(draft.steps, index, -1) });
                    }}
                  >
                    <ArrowUpIcon />
                  </IconButton>
                  <IconButton
                    label={t("down", { n })}
                    variant="ghost"
                    disabled={index === draft.steps.length - 1}
                    onClick={() => {
                      set({ steps: moveStep(draft.steps, index, 1) });
                    }}
                  >
                    <ArrowDownIcon />
                  </IconButton>
                  <IconButton
                    label={t("remove", { n })}
                    variant="ghost"
                    disabled={draft.steps.length === 1}
                    onClick={() => {
                      set({ steps: draft.steps.filter((_, at) => at !== index) });
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </div>
                {/* A picture from the library (PHO-1), which step mode shows; the server keeps its own copy. */}
                <PicturePicker
                  label={t("stepPicture", { n })}
                  value={{ id: step.photoId, url: step.photoUrl ?? null }}
                  onChange={(picture) => {
                    setStep(index, { photoId: picture.id, photoUrl: picture.url });
                  }}
                />
              </li>
            );
          })}
        </ol>
        {error === "steps" && (
          <p role="alert" className="text-caption text-member-coral-ink">
            {t("errors.steps")}
          </p>
        )}
        <Button
          variant="outline"
          className="self-start"
          disabled={draft.steps.length >= MAX_STEPS}
          onClick={() => {
            set({ steps: [...draft.steps, newStep()] });
          }}
        >
          <PlusIcon />
          {t("addStep")}
        </Button>
      </div>
      {stored && (
        <div className="rounded-card bg-surface-muted">
          <SwitchRow
            label={t("active")}
            description={t("activeHint")}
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
