// chore-form.tsx: a chore's fields as its editor shows them (the canvas's Chore editor board): title and emoji, who
// does it and whether they take turns, when, its times, what a miss does, its stars, and its switches.
"use client";

import { Temporal, scheduleOfKind, type Member } from "@app/shared";
import { XIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { DateField } from "@/components/date-field";
import { IconButton } from "@/components/icon-button";
import { MemberPicker } from "@/components/member-picker";
import { NumberStepper } from "@/components/number-stepper";
import { SegmentedControl } from "@/components/segmented-control";
import { TextField } from "@/components/text-field";
import { TimeField } from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  MAX_DUE_TIMES,
  MAX_POINTS,
  draftStart,
  withDueTime,
  type ChoreDraft,
  type ChoreDraftError,
} from "./chore-draft";
import { SchedulePicker } from "./schedule-picker";

/** A dozen emoji for the usual chores, one tap each; a chore without one shows a tick. */
const EMOJI = ["🧹", "🍽️", "🛏️", "🗑️", "🐈", "🐕", "🧺", "🪴", "💊", "🦷", "🎒", "📚"] as const;

export interface ChoreFormProps {
  readonly draft: ChoreDraft;
  readonly onChange: (draft: ChoreDraft) => void;
  /** Who can do chores: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** Today, in the household's zone: the schedule's start while the first day is cleared. */
  readonly today: Temporal.PlainDate;
  /** The household's first day of the week, 0 Sunday to 6 Saturday. */
  readonly weekStart: number;
  readonly hourCycle: "h12" | "h24";
  /** The field the last attempt to save found wrong. */
  readonly error?: ChoreDraftError | null;
  /** Whether the stars show: off while the household has points switched off (RWD-8). */
  readonly showPoints?: boolean;
  /** Whether the chore is stored, which offers pausing it. */
  readonly stored?: boolean;
  /** Whether saving starts the turns again from today (`restartsTurns`), which the turns' switch then says. */
  readonly restartsTurns?: boolean;
}

/**
 * A switch with its label and a line saying what it does, the label naming the switch; the routine form's Active too.
 *
 * @param props - The switch.
 * @param props.label - What it turns on.
 * @param props.description - What that means.
 * @param props.checked - Whether it's on.
 * @param props.onCheckedChange - Called with the new state.
 */
export function SwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 px-3.5 py-3">
      <span className="flex flex-1 flex-col">
        <span id={id} className="text-body font-semibold">
          {label}
        </span>
        <span className="text-caption text-text-muted">{description}</span>
      </span>
      <Switch aria-labelledby={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

/**
 * The form. Assignees keep the order they were picked in, which is the order turns go in; taking turns shows with two
 * or more. A stored schedule the picker doesn't offer stays as it is until another is picked.
 */
export function ChoreForm({
  draft,
  onChange,
  members,
  today,
  weekStart,
  hourCycle,
  error = null,
  showPoints = true,
  stored = false,
  restartsTurns = false,
}: ChoreFormProps) {
  const t = useTranslations("chores.form");
  const locale = useLocale();
  const emojiId = useId();
  const timesId = useId();
  const [newTime, setNewTime] = useState("");
  const set = (patch: Partial<ChoreDraft>) => {
    onChange({ ...draft, ...patch });
  };
  const start = draftStart(draft) ?? today;
  const choices: readonly string[] =
    draft.emoji === null || (EMOJI as readonly string[]).includes(draft.emoji)
      ? EMOJI
      : [draft.emoji, ...EMOJI];
  const names = draft.assigneeIds.flatMap(
    (id) => members.find((member) => member.id === id)?.name ?? [],
  );
  // Anyone's, or each their own; with turns taken, the switch's own line names the order.
  const whoNote =
    names.length === 0 ? t("anyone") : names.length > 1 && !draft.takeTurns ? t("each") : null;
  const clock = (time: string) =>
    Temporal.PlainTime.from(time).toLocaleString(locale, {
      hour: "numeric",
      minute: "2-digit",
      hourCycle: hourCycle === "h24" ? "h23" : "h12",
    });
  return (
    <div className="flex flex-col gap-5">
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

      <div className="flex flex-col gap-2">
        {/* Shown as the other fields' labels are, and hidden from assistive tech: the picker's group has the name. */}
        <p aria-hidden className="text-body font-medium">
          {t("who")}
        </p>
        <MemberPicker
          label={t("who")}
          members={members}
          selected={draft.assigneeIds}
          onChange={(ids) => {
            // The order picked is the order of turns: those kept stay where they were, and new ones join the end.
            const kept = draft.assigneeIds.filter((id) => ids.includes(id));
            set({ assigneeIds: [...kept, ...ids.filter((id) => !kept.includes(id))] });
          }}
        />
        {whoNote !== null && <p className="text-caption text-text-muted">{whoNote}</p>}
        {names.length > 1 && (
          <div className="rounded-card bg-surface-muted">
            <SwitchRow
              label={t("takeTurns")}
              description={t("turnOrder", { names: new Intl.ListFormat(locale).format(names) })}
              checked={draft.takeTurns}
              onCheckedChange={(takeTurns) => {
                set({ takeTurns });
              }}
            />
          </div>
        )}
        {restartsTurns && <p className="text-caption text-text-muted">{t("turnsRestart")}</p>}
      </div>

      <div className="flex flex-col gap-3">
        <DateField
          label={t("startsOn")}
          value={draft.startsOn}
          onValueChange={(startsOn) => {
            set({ startsOn });
          }}
          weekStart={weekStart}
          locale={locale}
          pickLabel={t("pickStart")}
          error={error === "startsOn" ? t("errors.startsOn") : undefined}
        />
        {draft.schedule === null ? (
          <div className="flex flex-col items-start gap-2">
            <p className="text-body text-text-muted">{t("customSchedule")}</p>
            <Button
              variant="outline"
              onClick={() => {
                set({ schedule: scheduleOfKind("daily", start) });
              }}
            >
              {t("pickSchedule")}
            </Button>
          </div>
        ) : (
          <SchedulePicker
            value={draft.schedule}
            onChange={(schedule) => {
              set({ schedule });
            }}
            startsOn={start}
            weekStart={weekStart}
          />
        )}
      </div>

      <div className="flex flex-col gap-2">
        <p id={timesId} className="text-body font-medium">
          {t("times")}
        </p>
        {draft.dueTimes.length > 0 && (
          <ul aria-labelledby={timesId} className="flex flex-wrap gap-2">
            {draft.dueTimes.map((time) => (
              <li
                key={time}
                className="flex items-center gap-1 rounded-pill border border-border bg-surface py-1 pr-1 pl-3 text-body font-bold tabular-nums"
              >
                {clock(time)}
                <IconButton
                  label={t("removeTime", { time: clock(time) })}
                  size="sm"
                  variant="ghost"
                  className="rounded-pill"
                  onClick={() => {
                    set({ dueTimes: draft.dueTimes.filter((other) => other !== time) });
                  }}
                >
                  <XIcon />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <TimeField
              label={t("newTime")}
              value={newTime}
              onValueChange={setNewTime}
              locale={locale}
              hourCycle={hourCycle}
              pickLabel={t("pickTime")}
            />
          </div>
          <Button
            variant="outline"
            disabled={newTime === "" || draft.dueTimes.length >= MAX_DUE_TIMES}
            onClick={() => {
              set({ dueTimes: withDueTime(draft.dueTimes, newTime) });
              setNewTime("");
            }}
          >
            {t("addTime")}
          </Button>
        </div>
        <p className="text-caption text-text-muted">{t("timesHint")}</p>
      </div>

      <SegmentedControl
        label={t("missed")}
        value={draft.missedPolicy}
        onValueChange={(missedPolicy) => {
          set({ missedPolicy });
        }}
        options={[
          { value: "expire", label: t("expire") },
          { value: "rollover", label: t("rollover") },
        ]}
      />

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
            max={MAX_POINTS}
            label={t("stars")}
            valueText={t("starCount", { count: draft.points })}
            fewerLabel={t("fewerStars")}
            moreLabel={t("moreStars")}
          />
        </div>
      )}

      <div className="flex flex-col divide-y divide-border rounded-card border border-border">
        <SwitchRow
          label={t("approval")}
          description={t("approvalHint")}
          checked={draft.requiresApproval}
          onCheckedChange={(requiresApproval) => {
            set({ requiresApproval });
          }}
        />
        <SwitchRow
          label={t("onDisplays")}
          description={t("onDisplaysHint")}
          checked={draft.showOnDisplay}
          onCheckedChange={(showOnDisplay) => {
            set({ showOnDisplay });
          }}
        />
        {stored && (
          <SwitchRow
            label={t("active")}
            description={t("activeHint")}
            checked={draft.active}
            onCheckedChange={(active) => {
              set({ active });
            }}
          />
        )}
      </div>
    </div>
  );
}
