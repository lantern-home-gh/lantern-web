// chore-checks.tsx: checking off a day's chores wherever they show, the Chores screen and Home's card alike: who may
// check which column, who is credited, a card's words, and the "Who did it?" asked for anyone's chore or on a hold.
"use client";

import type { ChoreOccurrenceView, MemberRole, Temporal } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { ChoreCardProps } from "@/components/chores/chore-card";
import { WhoDialog } from "@/components/who-dialog";
import { reportEvent } from "@/lib/reports";
import { choresHold } from "./chore-hold";
import { mayCheckChores } from "./chore-may-check";
import type { Surface } from "./navigation";
import type { ChoreOccurrenceShown } from "./offline-chores";
import { useChoreWrites } from "./offline-writes-chores";
import { overdueDay } from "./overdue-day";
import { useHousehold, useMembers, usePointsOn } from "./queries";

/** An occurrence waiting for who did it: anyone's chore, or any chore an adult held. */
interface Asking {
  readonly occurrence: ChoreOccurrenceView;
  /** Its column: a member's id, offered alone, or null for anyone's, which offers the columns on screen. */
  readonly columnId: string | null;
  /** Whether Skipped is offered too: a hold's, an adult's or admin's in the app (#2033). */
  readonly skip: boolean;
  /** Called once it's done, when it was the column's last chore. */
  readonly onFinished?: () => void;
}

/** What `useChoreChecks` gives a screen. */
export interface ChoreChecks {
  /**
   * Whether a column's chores can be checked here on the day shown; a column is its member's id, or null for anyone's.
   * Never on a day after today.
   */
  readonly mayCheck: (columnId: string | null) => boolean;
  /**
   * A `ChoreCard`'s props for an occurrence in a column: its words, its state, and its check, which completes or undoes
   * it. `onFinished` runs once it is done, for a column's last chore.
   */
  readonly cardProps: (
    occurrence: ChoreOccurrenceShown,
    columnId: string | null,
    onFinished?: () => void,
  ) => ChoreCardProps;
  /** A wall-clock time ("07:30") on the day, worded as the household writes times. */
  readonly slot: (time: string) => string;
  /**
   * The "Who did it?" dialog for anyone's chore on a display's tap, or any chore an adult or admin holds in the app,
   * which also offers Skipped; render it once.
   */
  readonly whoDialog: ReactNode;
}

/**
 * Checking off one day's chores (CHR-3): the rules both the Chores screen and Home's chores card follow.
 *
 * - **Who may:** a display checks anyone's (MEM-1's no-PIN set); in the app an adult or admin checks every column, a
 *   child their own and anyone's, and the contributor none; and nobody a day after today, which the server refuses
 *   (`mayCheckChores`).
 * - **Who is credited:** the column tapped, on a display or when an adult checks a child's in the app; anyone's chore
 *   asks who on a display, and in the app is the signed-in member's, unless an adult or admin holds its check to choose
 *   (#789). A child may credit only themselves (`activities.complete`), so a child's hold is only a tap.
 * - **Skipping:** an adult's or admin's hold on any open chore in the app offers Skipped after who did it (#2033): a
 *   member's chore is skipped in their name, anyone's in the signed-in member's. It earns nothing, and a tap on the
 *   skipped chore brings it back, as a tap undoes a done one.
 * - **The write** is queued (`useChoreWrites`), so it lands offline too; a refused one is reported by the queue.
 * - **An overdue time done or skipped** leaves today's list, since it's settled on the day it was due, where alone it can
 *   be undone (decision 506): a toast says so and offers Undo, so it doesn't just vanish (#1403).
 *
 * @param options - Where the chores show, and who is looking.
 * @param options.surface - The app or a display.
 * @param options.from - Where the checks are, for usage reports; the Chores screen by default.
 * @param options.role - In the app, the signed-in member's role; none on a display.
 * @param options.selfId - In the app, the signed-in member.
 * @param options.day - The day shown, for its chores' times and whether it has come.
 * @param options.today - The household's today.
 * @param options.whoIds - The members offered when asked who did anyone's chore: the columns on screen.
 * @returns The checks.
 */
export function useChoreChecks({
  surface,
  from = "chores",
  role,
  selfId,
  day,
  today,
  whoIds,
}: {
  readonly surface: Surface;
  /** Where the checks are, for usage reports: the Chores screen, Home's card, or a display's Today panel. */
  readonly from?: "chores" | "home" | "today-panel";
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
  readonly day: Temporal.PlainDate;
  readonly today: Temporal.PlainDate;
  readonly whoIds: readonly string[];
}): ChoreChecks {
  const t = useTranslations("app.chores");
  const locale = useLocale();
  const household = useHousehold();
  const timeZone = household.data?.timezone ?? "UTC";
  const hourCycle = household.data?.timeFormat === "h24" ? "h23" : "h12";
  // With points off (RWD-8), no star chips show.
  const pointsOn = usePointsOn();
  const members = useMembers();
  const writes = useChoreWrites();
  const [asking, setAsking] = useState<Asking | null>(null);
  const memberOf = (id: string) => members.data?.find((member) => member.id === id);
  const mayCheck = (columnId: string | null) =>
    mayCheckChores({ surface, role, selfId, columnId, day, today });
  const clock = new Intl.DateTimeFormat(locale, {
    hour: "numeric",
    minute: "2-digit",
    hourCycle,
    timeZone,
  });
  const slot = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    return clock.format(
      day.toZonedDateTime({ timeZone, plainTime: { hour: hour ?? 0, minute: minute ?? 0 } })
        .epochMilliseconds,
    );
  };
  // A write the server refuses is reported by the queue's own notices, so the screen lets its promise go.
  const send = (write: Promise<unknown>) => {
    write.catch(() => undefined);
  };
  // An overdue time settled leaves the day, so its Undo is in a toast; it names the same member, which a chore each
  // assignee does their own copy of needs.
  const settled = (
    occurrence: ChoreOccurrenceView,
    memberId: string | undefined,
    words: "overdueDone" | "overdueSkipped",
  ) => {
    if (!occurrence.overdue) return;
    toast(t(words, { title: occurrence.title, day: overdueDay(occurrence.date, today, locale) }), {
      action: {
        label: t("undo"),
        onClick: () => {
          send(writes.undo(occurrence, memberId));
        },
      },
    });
  };
  // Completes an occurrence for whoever did it.
  const complete = (occurrence: ChoreOccurrenceView, memberId?: string) => {
    send(writes.complete(occurrence, memberId));
    reportEvent({
      name: "chore.completed",
      fields: { from, approval: occurrence.requiresApproval },
    });
    settled(occurrence, memberId, "overdueDone");
  };
  // Skips an occurrence (#2033): in its column's member's name, or for anyone's the signed-in member's.
  const skip = (occurrence: ChoreOccurrenceView, memberId?: string) => {
    send(writes.skip(occurrence, memberId));
    settled(occurrence, memberId, "overdueSkipped");
  };
  const toggle = (
    occurrence: ChoreOccurrenceShown,
    columnId: string | null,
    done: boolean,
    onFinished?: () => void,
  ) => {
    if (!done) {
      send(writes.undo(occurrence, columnId ?? undefined));
    } else if (columnId !== null) {
      // The column tapped is who did it: on a display, or an adult checking a child's in the app (CHR-3).
      complete(occurrence, columnId);
      onFinished?.();
    } else if (surface === "display") {
      setAsking({ occurrence, columnId, skip: false, onFinished });
    } else {
      // In the app, anyone's chore is the signed-in member's, named so the overlay shows it in their name.
      complete(occurrence, selfId ?? undefined);
      onFinished?.();
    }
  };
  const cardProps = (
    occurrence: ChoreOccurrenceShown,
    columnId: string | null,
    onFinished?: () => void,
  ): ChoreCardProps => {
    const { completion } = occurrence;
    const who = completion === null ? undefined : memberOf(completion.memberId);
    const at = completion === null ? "" : clock.format(completion.completedAt.epochMilliseconds);
    const doneBy =
      completion === null
        ? null
        : completion.status === "pending_approval"
          ? t("waiting")
          : completion.status === "skipped"
            ? t("skipped")
            : occurrence.time === null
              ? t("doneBy", { name: who?.name ?? "", time: at })
              : t("doneAt", { slot: slot(occurrence.time), name: who?.name ?? "", time: at });
    return {
      title: occurrence.title,
      emoji: occurrence.emoji,
      time: occurrence.time === null ? null : slot(occurrence.time),
      stars: pointsOn ? occurrence.points : null,
      overdue: occurrence.overdue
        ? t("overdue", { day: overdueDay(occurrence.date, today, locale) })
        : null,
      state:
        completion === null
          ? "open"
          : completion.status === "pending_approval"
            ? "pending"
            : completion.status === "skipped"
              ? "skipped"
              : "done",
      doneBy,
      color: columnId === null ? null : (memberOf(columnId)?.color ?? null),
      pending: occurrence.pending === true,
      disabled: !mayCheck(columnId),
      onToggle: (done) => {
        toggle(occurrence, columnId, done, onFinished);
      },
      onHold: choresHold({ surface, role, open: completion === null })
        ? () => {
            setAsking({ occurrence, columnId, skip: true, onFinished });
          }
        : undefined,
    };
  };
  const whoDialog = (
    <WhoDialog
      open={asking !== null}
      onOpenChange={(open) => {
        if (!open) setAsking(null);
      }}
      title={t("who")}
      members={(asking?.columnId == null ? whoIds : [asking.columnId]).flatMap(
        (id) => memberOf(id) ?? [],
      )}
      nobody={asking?.skip === true ? t("skipped") : undefined}
      onPick={(memberId) => {
        if (asking !== null && memberId !== null) {
          complete(asking.occurrence, memberId);
          asking.onFinished?.();
        } else if (asking !== null) {
          skip(asking.occurrence, asking.columnId ?? selfId ?? undefined);
        }
        setAsking(null);
      }}
    />
  );
  return { mayCheck, cardProps, slot, whoDialog };
}
