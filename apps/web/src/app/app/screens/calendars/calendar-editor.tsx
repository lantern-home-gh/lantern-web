// calendar-editor.tsx: one calendar's settings: name, colour, whether it shows, its usual members, its place in the
// order, and deleting it with its events.

// For a subscribed calendar, where it comes from, how its last sync went, Sync now, and unsubscribing; for any calendar
// of imported events, the events hidden from it.

"use client";

import type { Calendar, Member, MemberColor } from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { ColorPicker } from "@/components/color-picker";
import { IconButton } from "@/components/icon-button";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { SettingsSection } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { usePressed } from "@/lib/use-pressed";
import { appPath, navigate } from "../../router";
import { ConfirmDialog, failureOf } from "../family/dialogs";
import { nextColor } from "../family/form";
import { holdsImportedEvents } from "../calendar/sources";
import {
  useCreateCalendar,
  useDeleteCalendar,
  useSyncCalendar,
  useUpdateCalendar,
} from "./mutations";
import { deleteChoice } from "./delete-choice";
import { HiddenEvents } from "./hidden-events";
import { useSyncStatus } from "./sync-status";

export interface CalendarEditorProps {
  /** The calendar, or none for a new one. */
  readonly calendar: Calendar | undefined;
  /** Every calendar, for the next free colour and the order. */
  readonly calendars: readonly Calendar[];
  /** The active members, for the usual-members picker. */
  readonly members: readonly Member[];
}

const LIST = appPath("more", "settings", "calendars");

/** The editor. */
export function CalendarEditor({ calendar, calendars, members }: CalendarEditorProps) {
  const t = useTranslations("app.calendars");
  const colors = useTranslations("setup.colors");
  const [name, setName] = useState(calendar?.name ?? "");
  const [color, setColor] = useState<MemberColor>(() => calendar?.color ?? nextColor(calendars));
  const [visible, setVisible] = useState(calendar?.visible ?? true);
  const [memberIds, setMemberIds] = useState<string[]>([...(calendar?.defaultMemberIds ?? [])]);
  const [nameError, setNameError] = useState(false);
  const [failure, setFailure] = useState<"invalid" | "unavailable" | "lastCalendar" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const create = useCreateCalendar();
  const update = useUpdateCalendar();
  const remove = useDeleteCalendar();
  const press = usePressed(create.isPending || update.isPending);
  const saving = press("save");
  const visibleId = useId();
  // A calendar moves among its own kind: local calendars, or subscribed ones.
  const kind = calendar?.kind ?? "local";
  const subscribed = kind === "feed";
  const locals = calendars.filter((c) => c.kind === kind);
  // Only the last local calendar is kept, whatever this one's kind (#1398).
  const removal = deleteChoice(kind, calendars);
  const sync = useSyncCalendar();
  const syncStatus = useSyncStatus();
  const position = calendar === undefined ? -1 : locals.findIndex((c) => c.id === calendar.id);
  // The birthdays, meals, and to-dos calendars are virtual (MEM-3, MEAL-5, LST-8): they can only be shown or hidden.
  const switchOnly =
    calendar?.kind === "birthdays" || calendar?.kind === "meals" || calendar?.kind === "todos";

  /**
   * Saves the form, then returns to the list.
   */
  async function save() {
    const trimmed = name.trim();
    setNameError(!switchOnly && trimmed === "");
    if (!switchOnly && trimmed === "") return;
    setFailure(null);
    try {
      const body = { name: trimmed, color, visible, defaultMemberIds: memberIds };
      if (calendar === undefined) await create.mutateAsync(body);
      else await update.mutateAsync({ id: calendar.id, body: switchOnly ? { visible } : body });
      navigate(LIST);
    } catch (error) {
      setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
    }
  }

  /**
   * Moves the calendar one place.
   *
   * @param delta - -1 up, +1 down.
   */
  async function move(delta: -1 | 1) {
    if (calendar === undefined) return;
    setFailure(null);
    try {
      await update.mutateAsync({ id: calendar.id, body: { sortOrder: position + delta } });
    } catch (error) {
      setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {switchOnly && (
          <p className="text-body text-text-muted">
            {t(
              calendar.kind === "meals"
                ? "editor.mealsHint"
                : calendar.kind === "todos"
                  ? "editor.todosHint"
                  : "editor.birthdaysHint",
            )}
          </p>
        )}
        {!switchOnly && (
          <>
            <TextField
              label={t("editor.name")}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
              }}
              autoComplete="off"
              error={nameError ? t("editor.nameRequired") : undefined}
            />
            <ColorPicker
              label={t("editor.color")}
              value={color}
              colorName={(value) => colors(value)}
              onValueChange={setColor}
            />
            <div className="flex flex-col gap-2">
              <MemberPicker
                label={t("editor.members")}
                members={members}
                selected={memberIds}
                onChange={setMemberIds}
              />
              <p className="text-caption text-text-muted">{t("editor.membersHint")}</p>
            </div>
          </>
        )}
        <div className="flex min-h-8 items-center justify-between gap-4">
          <span id={visibleId} className="text-body font-semibold">
            {t("editor.visible")}
          </span>
          <Switch aria-labelledby={visibleId} checked={visible} onCheckedChange={setVisible} />
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <Button type="submit" className="self-start" {...saving}>
          {saving.pending
            ? t("editor.saving")
            : calendar === undefined
              ? t("editor.create")
              : t("editor.save")}
        </Button>
      </form>

      {calendar?.subscription != null && (
        <SettingsSection title={t("subscription.title")}>
          <p className="text-body">
            {t("subscription.from", {
              source:
                calendar.subscription.provider === "other"
                  ? calendar.subscription.host
                  : t(`providers.${calendar.subscription.provider}`),
            })}
          </p>
          <p
            role="status"
            className={
              calendar.subscription.errorCode === null
                ? "text-body text-text-muted"
                : "text-body text-member-coral-ink"
            }
          >
            {syncStatus(calendar)}
          </p>
          <p className="text-caption text-text-muted">{t("subscription.readOnly")}</p>
          <SelectField
            label={t("subscription.interval")}
            value={String(calendar.subscription.intervalMinutes)}
            disabled={update.isPending}
            onValueChange={(value) => {
              setFailure(null);
              update.mutate(
                { id: calendar.id, body: { syncIntervalMinutes: Number(value) } },
                {
                  onError: (error) => {
                    setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
                  },
                },
              );
            }}
            options={intervalOptions(calendar.subscription.intervalMinutes, (minutes) =>
              t(`subscription.intervals.${minutes}`),
            )}
          />
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            pending={sync.isPending}
            onClick={() => {
              setFailure(null);
              sync.mutate(
                { id: calendar.id },
                {
                  onError: (error) => {
                    setFailure(failureOf(error) === "unavailable" ? "unavailable" : "invalid");
                  },
                },
              );
            }}
          >
            {sync.isPending ? t("subscription.syncing") : t("subscription.syncNow")}
          </Button>
        </SettingsSection>
      )}
      {/* An invite or a linked household's event can be hidden as a feed's can, and shown again here. */}
      {calendar !== undefined && holdsImportedEvents(calendar.kind) && (
        <HiddenEvents calendarId={calendar.id} />
      )}

      {calendar !== undefined && !switchOnly && (
        <>
          <SettingsSection title={t("editor.orderTitle")}>
            <p className="text-caption text-text-muted">
              {t("editor.orderPosition", { position: position + 1, count: locals.length })}
            </p>
            <div className="flex gap-3">
              <IconButton
                label={t("editor.moveUp")}
                variant="secondary"
                {...press("up", () => {
                  void move(-1);
                })}
                disabled={position <= 0 || update.isPending}
              >
                <ArrowUpIcon />
              </IconButton>
              <IconButton
                label={t("editor.moveDown")}
                variant="secondary"
                {...press("down", () => {
                  void move(1);
                })}
                disabled={position >= locals.length - 1 || update.isPending}
              >
                <ArrowDownIcon />
              </IconButton>
            </div>
          </SettingsSection>

          <SettingsSection
            title={subscribed ? t("editor.unsubscribeTitle") : t("editor.deleteTitle")}
          >
            <p className="text-caption text-text-muted">
              {removal === "unsubscribe"
                ? t("editor.unsubscribeHint")
                : removal === "holiday"
                  ? t("holidays.deleteHint")
                  : removal === "last"
                    ? t("editor.lastCalendar")
                    : removal === "linked"
                      ? t("editor.linkedHint")
                      : t("editor.deleteHint")}
            </p>
            {removal !== "linked" && (
              <Button
                type="button"
                variant="destructive"
                className="self-start"
                disabled={removal === "last"}
                onClick={() => {
                  setConfirming(true);
                }}
              >
                {subscribed ? t("editor.unsubscribe") : t("editor.delete")}
              </Button>
            )}
          </SettingsSection>

          <ConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            title={subscribed ? t("unsubscribeDialog.title") : t("deleteDialog.title")}
            description={
              subscribed
                ? t("unsubscribeDialog.description", { name: calendar.name })
                : t("deleteDialog.description", { name: calendar.name })
            }
            confirmLabel={subscribed ? t("editor.unsubscribe") : t("editor.delete")}
            onConfirm={async () => {
              try {
                await remove.mutateAsync({ id: calendar.id });
                navigate(LIST);
              } catch (error) {
                setFailure(failureOf(error) === "unavailable" ? "unavailable" : "lastCalendar");
                throw error;
              }
            }}
          />
        </>
      )}
    </div>
  );
}

/** The intervals Settings offers (CAL-6), in minutes, as text for the select and the message keys; 15 is the default. */
const INTERVALS = ["5", "15", "30", "60", "360", "1440"] as const;

/**
 * The interval choices, plus the current one if the API set something Settings doesn't offer, so it still shows.
 *
 * @param current - The subscription's interval, in minutes.
 * @param label - The label of an offered interval.
 * @returns The options, shortest first.
 */
function intervalOptions(
  current: number,
  label: (minutes: (typeof INTERVALS)[number]) => string,
): { value: string; label: string }[] {
  const offered = INTERVALS.map((minutes) => ({ value: minutes, label: label(minutes) }));
  if (offered.some((option) => option.value === String(current))) return offered;
  const other = { value: String(current), label: String(current) };
  return [...offered, other].sort((a, b) => Number(a.value) - Number(b.value));
}
