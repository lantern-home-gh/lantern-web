// countdown-editor.tsx: a countdown's editor: its title and emoji, what it counts to (a day, a member's birthday, or
// the event it was made from), its members, and whether displays show it; and deleting it.

"use client";

import { Temporal, ApiError, type Countdown, type CountdownTarget, type Member } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { DateField } from "@/components/date-field";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useHousehold } from "@/lib/queries";
import { appPath, navigate } from "../../router";
import { ConfirmDialog, failureOf } from "../family/dialogs";
import { useCreateCountdown, useDeleteCountdown, useUpdateCountdown } from "./mutations";

export interface CountdownEditorProps {
  /** The countdown, or `undefined` for a new one. */
  readonly countdown: Countdown | undefined;
  readonly members: readonly Member[];
  /** For a new countdown made from an event's detail: the event, which becomes its target. */
  readonly event: { readonly id: string; readonly title: string } | null;
}

/** A handful of emoji to pick from with one tap; a countdown without one shows an hourglass. */
const EMOJI = ["🎉", "🎂", "🏖️", "✈️", "🏕️", "🎄", "🎃", "🎓", "⚽", "🎁"] as const;

const LIST = appPath("countdowns");

type Kind = CountdownTarget["kind"];

/** The editor. */
export function CountdownEditor({ countdown, members, event }: CountdownEditorProps) {
  const t = useTranslations("app.countdowns");
  const locale = useLocale();
  const household = useHousehold();
  const initial =
    countdown?.target ?? (event === null ? null : { kind: "event", eventId: event.id });
  const [title, setTitle] = useState(countdown?.title ?? event?.title ?? "");
  const [emoji, setEmoji] = useState<string | null>(countdown?.emoji ?? null);
  const [kind, setKind] = useState<Kind>(initial?.kind ?? "date");
  const [date, setDate] = useState(initial?.kind === "date" ? initial.date.toString() : "");
  const withBirthdays = members.filter((member) => member.birthday !== null);
  const [birthdayOf, setBirthdayOf] = useState(
    initial?.kind === "birthday" ? initial.memberId : (withBirthdays[0]?.id ?? ""),
  );
  const [memberIds, setMemberIds] = useState<string[]>([...(countdown?.memberIds ?? [])]);
  const [onDisplays, setOnDisplays] = useState(countdown?.showOnDisplay ?? true);
  const [missing, setMissing] = useState({ title: false, date: false });
  const [failure, setFailure] = useState<
    "past_date" | "no_next_occurrence" | "invalid" | "unavailable" | null
  >(null);
  const [confirming, setConfirming] = useState(false);
  const create = useCreateCountdown();
  const update = useUpdateCountdown();
  const remove = useDeleteCountdown();
  const pending = create.isPending || update.isPending;
  const displaysId = useId();
  // The kinds on offer: an event target only for the countdown that has one (made from an event's detail).
  const kinds: Kind[] =
    initial?.kind === "event" ? ["event", "date", "birthday"] : ["date", "birthday"];

  function target(): CountdownTarget | null {
    if (kind === "event" && initial?.kind === "event") return initial;
    if (kind === "birthday") return birthdayOf === "" ? null : { kind, memberId: birthdayOf };
    return date === "" ? null : { kind: "date", date: Temporal.PlainDate.from(date) };
  }

  async function save() {
    const chosen = target();
    const found = { title: title.trim() === "", date: chosen === null };
    setMissing(found);
    if (found.title || chosen === null) return;
    setFailure(null);
    const body = {
      title: title.trim(),
      emoji,
      target:
        chosen.kind === "date" ? { kind: "date" as const, date: chosen.date.toString() } : chosen,
      showOnDisplay: onDisplays,
      memberIds,
    };
    try {
      if (countdown === undefined) await create.mutateAsync(body);
      else await update.mutateAsync({ id: countdown.id, body });
      navigate(LIST);
    } catch (error) {
      const code = error instanceof ApiError ? error.problem.code : null;
      setFailure(
        code === "past_date" || code === "no_next_occurrence"
          ? code
          : failureOf(error) === "unavailable"
            ? "unavailable"
            : "invalid",
      );
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-4"
        onSubmit={(submitted) => {
          submitted.preventDefault();
          void save();
        }}
      >
        <TextField
          label={t("editor.title")}
          value={title}
          autoComplete="off"
          onChange={(changed) => {
            setTitle(changed.target.value);
          }}
          error={missing.title ? t("editor.titleRequired") : undefined}
        />
        <div className="flex flex-col gap-2">
          <p id="countdown-emoji" className="text-body font-medium">
            {t("editor.emoji")}
          </p>
          <ToggleGroup
            variant="outline"
            aria-labelledby="countdown-emoji"
            className="flex-wrap"
            value={emoji === null ? [] : [emoji]}
            onValueChange={(values: unknown[]) => {
              // A tap on the pressed one clears it, leaving the hourglass.
              const next = EMOJI.find((value) => value === values[0]);
              setEmoji(next ?? null);
            }}
          >
            {EMOJI.map((value) => (
              <ToggleGroupItem key={value} value={value} aria-label={value}>
                {value}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex flex-col gap-2">
          <p id="countdown-kind" className="text-body font-medium">
            {t("editor.countsTo")}
          </p>
          <ToggleGroup
            variant="outline"
            aria-labelledby="countdown-kind"
            value={[kind]}
            onValueChange={(values: unknown[]) => {
              const next = kinds.find((value) => value === values[0]);
              if (next !== undefined) setKind(next);
            }}
          >
            {kinds.map((value) => (
              <ToggleGroupItem key={value} value={value}>
                {t(`editor.kinds.${value}`)}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        {kind === "event" && <p className="text-body text-text-muted">{t("editor.eventHint")}</p>}
        {kind === "date" && (
          <DateField
            label={t("editor.date")}
            value={date}
            onValueChange={setDate}
            weekStart={household.data?.weekStart ?? 0}
            locale={locale}
            pickLabel={t("editor.pickDate")}
            error={missing.date ? t("editor.dateRequired") : undefined}
          />
        )}
        {kind === "birthday" &&
          (withBirthdays.length === 0 ? (
            <p className="text-body text-text-muted">{t("editor.noBirthdays")}</p>
          ) : (
            <SelectField
              label={t("editor.birthdayOf")}
              value={birthdayOf}
              onValueChange={setBirthdayOf}
              options={withBirthdays.map((member) => ({ value: member.id, label: member.name }))}
            />
          ))}
        <div className="flex flex-col gap-2">
          <p className="text-body font-medium">{t("editor.members")}</p>
          <MemberPicker
            label={t("editor.members")}
            members={members}
            selected={memberIds}
            onChange={setMemberIds}
          />
        </div>
        <div className="flex min-h-8 items-center justify-between gap-4">
          <span id={displaysId} className="text-body font-semibold">
            {t("editor.onDisplays")}
          </span>
          <Switch
            aria-labelledby={displaysId}
            checked={onDisplays}
            onCheckedChange={setOnDisplays}
          />
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <Button type="submit" disabled={pending} className="self-start">
          {pending
            ? t("editor.saving")
            : countdown === undefined
              ? t("editor.create")
              : t("editor.save")}
        </Button>
      </form>
      {countdown !== undefined && (
        <>
          <SettingsSection title={t("editor.deleteTitle")}>
            <Button
              type="button"
              variant="destructive"
              className="self-start"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("editor.delete")}
            </Button>
          </SettingsSection>
          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={t("deleteDialog.title")}
            description={t("deleteDialog.description", { title: countdown.title })}
            confirmLabel={t("editor.delete")}
            onConfirm={async () => {
              await remove.mutateAsync({ id: countdown.id });
              navigate(LIST);
            }}
          />
        </>
      )}
    </div>
  );
}
