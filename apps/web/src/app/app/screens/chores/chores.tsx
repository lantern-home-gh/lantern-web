// chores.tsx: the Chores screen (SPEC Section 8.5), shared by the app and displays: a day's chores in a column per
// member and anyone's, routines on top, checked off with a tap and undone with another, under a strip of days.
"use client";

import {
  HABIT_LOG_DAYS_BACK,
  Temporal,
  periodStart,
  placeAnyoneDone,
  type Member,
  type MemberRole,
} from "@app/shared";
import {
  CalendarRangeIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GiftIcon,
  HistoryIcon,
  ListIcon,
  PlusIcon,
  StarIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import { CELEBRATIONS, Celebration, type CelebrationKind } from "@/components/celebration";
import { DialogPresence } from "@/components/dialog-presence";
import { LoadingColumns, LoadingRows } from "@/components/loading-skeletons";
import { ChoreCard } from "@/components/chores/chore-card";
import { ChoreColumn, type ChoreColumnProps } from "@/components/chores/chore-column";
import { ANYONE_TAB, ColumnTabs } from "@/components/chores/column-tabs";
import { HabitCard } from "@/components/chores/habit-card";
import { RoutineCard } from "@/components/chores/routine-card";
import { GoalProgress } from "@/components/rewards/goal-progress";
import { IconButton } from "@/components/icon-button";
import { MemberAvatar } from "@/components/member-avatar";
import { MovingRow } from "@/components/moving-row";
import { SegmentedControl } from "@/components/segmented-control";
import { TabCount, tabName } from "@/components/tab-bar";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import { DATE_PARAM, parseDateParam, setDateParam } from "@/lib/date-param";
import { useAddRequest } from "@/lib/add-request";
import { openPage } from "@/lib/back-navigation";
import { useChoreChecks } from "@/lib/chore-checks";
import { useChoreRows } from "@/lib/chore-rows";
import { useCelebrationSound } from "@/lib/celebrate";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import {
  useChoreDayView,
  type ChoreOccurrenceShown,
  type RoutineShown,
} from "@/lib/offline-chores";
import { useRoutineWrites } from "@/lib/offline-writes-chores";
import { useHabitWrites } from "@/lib/offline-writes-habits";
import { useHabitsView, type HabitShown } from "@/lib/offline-habits";
import {
  useChores,
  useHousehold,
  useMembers,
  usePointsOn,
  useRedemptions,
  useRoutines,
} from "@/lib/queries";
import { useFocusHandoff } from "@/lib/use-focus-handoff";
import { useNow } from "@/lib/use-now";
import { reportEvent } from "@/lib/reports";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { AllChores } from "./all-chores";
import { ApprovalQueue } from "./approval-queue";
import { ChoreEditor } from "./chore-editor";
import { COLUMN_PARAM, shownColumn } from "./column-tab";
import { HistoryPage } from "./history";
import { RecapPage } from "./recap";
import { PointsPage } from "./points";
import { RoutineEditor } from "./routine-editor";
import { RoutineList } from "./routine-list";
import { HabitEditor } from "./habit-editor";
import { HabitList } from "./habit-list";
import { RoutineMode } from "./routine-mode";
import { ChoresWeek } from "./week";
import { VIEW_PARAM, parseChoresView, weekOf, type ChoresView } from "./week-view";

/**
 * A day's column whose chores move as they are done (#693): a chore checked off stays where it was for a moment, shown
 * done, then slides down into the Done section, and one undone slides back up among the open ones the same way, never
 * leaving the column to come back (`useChoreRows`, #2045).
 *
 * @param props - The column's own props, its chores, how to show one, and what goes before them.
 * @param props.occurrences - The column's chores on the day.
 * @param props.card - A chore's card, given whether it is the column's last one open.
 * @param props.before - What leads the open chores: a member's routines.
 */
function DayColumn({
  occurrences,
  card,
  before,
  ...column
}: Omit<ChoreColumnProps, "children" | "doneCards" | "ref"> & {
  readonly occurrences: readonly ChoreOccurrenceShown[];
  readonly card: (occurrence: ChoreOccurrenceShown, lastOpen: boolean) => ReactNode;
  readonly before?: ReactNode;
}) {
  const { open, done, openCount, listRef } = useChoreRows(occurrences);
  return (
    <ChoreColumn
      {...column}
      ref={listRef}
      doneCards={
        done.length === 0
          ? undefined
          : done.map((row) => (
              <MovingRow key={row.key} motion={row.motion} focusKey={row.key} moveKey={row.key}>
                {card(row.occurrence, false)}
              </MovingRow>
            ))
      }
    >
      {before}
      {open.map((row) => (
        <MovingRow key={row.key} motion={row.motion} focusKey={row.key} moveKey={row.key}>
          {card(row.occurrence, openCount === 1 && row.occurrence.completion === null)}
        </MovingRow>
      ))}
    </ChoreColumn>
  );
}

/**
 * The screen.
 *
 * @param props - Where it is shown, and who may check what.
 * @param props.surface - The app or a display.
 * @param props.role - In the app, the signed-in member's role: a child checks only their own column, and the
 *   contributor none (MEM-1). None on a display, which checks anyone's.
 * @param props.selfId - In the app, the signed-in member, whose own column a phone starts on.
 * @param props.memberIds - On a display, the members it shows; null for everyone.
 * @param props.canEdit - Whether chores can be added and changed now (`activities.write`): an adult or admin in the
 *   app, or a display while an adult's PIN is in force.
 * @param props.canDelete - Whether a chore can be deleted now (`records.delete`).
 * @param props.requestPin - On a display, asks for an adult's PIN, then runs what was asked for.
 * @param props.view - The path under the tab: `["all"]` lists every chore, `["recap"]` is the week's recap, and in the
 *   app `["points"]` and `["history"]` are the adults' Points and History pages; anything else is the day. The shells
 *   show `["rewards"]`, the Rewards page, themselves.
 * @param props.defaultView - The view while the address names none: on a display, its `choresView`; else the day.
 *
 * Side effect: replaces the address with the day chosen (`?date=`) and, on a phone, the tab chosen (`?member=`), so
 * Back leaves the screen rather than stepping through days or tabs.
 */
export function ChoresScreen({
  surface,
  role,
  selfId,
  memberIds = null,
  canEdit = false,
  canDelete = false,
  requestPin,
  view = [],
  defaultView = "day",
}: {
  readonly surface: Surface;
  readonly role?: MemberRole | null;
  readonly selfId?: string | null;
  readonly memberIds?: readonly string[] | null;
  readonly canEdit?: boolean;
  readonly canDelete?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly view?: readonly string[];
  /** The view without `?view=` in the address: a display's `choresView`, else the day. */
  readonly defaultView?: ChoresView;
}) {
  const t = useTranslations("app.chores");
  const locale = useLocale();
  const household = useHousehold();
  // The household's zone, as the shells' warmup uses, so today's key is the one kept for offline use.
  const timeZone = household.data?.timezone ?? "UTC";
  // With points off (RWD-8), no star chips or balances show, and there are no rewards.
  const pointsOn = usePointsOn();
  // Rewards is a page under Chores (#1212). Its button counts the requests waiting for an answer, for those who give
  // one: adults and admins in the app, and everyone at a display, where an adult answers after a PIN (RWD-4).
  const showsWaiting = surface === "display" || canEdit;
  const waiting = useRedemptions("requested", pointsOn && showsWaiting).data?.length ?? 0;
  const rewardsT = useTranslations("rewards");
  const rewardsBadge = showsWaiting
    ? { count: waiting, label: rewardsT("badge", { count: waiting }) }
    : undefined;
  const now = useNow(timeZone);
  const today = now.toPlainDate();
  const params = useSearchParams();
  const day = parseDateParam(params.get(DATE_PARAM)) ?? today;
  const { data: chores, isPending: loading, unavailableOffline: offlineDay } = useChoreDayView(day);
  // Anyone's chore someone did shows in their column, Anyone's keeps the rest (#1188).
  const placed =
    chores === undefined
      ? undefined
      : { ...chores, ...placeAnyoneDone(chores.columns, chores.anyone) };
  const members = useMembers();
  // The column celebrating its last chore just done (THM-2), and the effect, taken in turn.
  const [celebrating, setCelebrating] = useState<{
    column: string;
    name: string;
    kind: CelebrationKind;
  } | null>(null);
  const [turn, setTurn] = useState(0);
  const chime = useCelebrationSound();
  const celebrate = (column: string, name: string) => {
    setCelebrating({ column, name, kind: CELEBRATIONS[turn % CELEBRATIONS.length] ?? "confetti" });
    setTurn(turn + 1);
    chime();
  };
  // The routine open in step mode, by its id and its member's column.
  const [stepping, setStepping] = useState<{ routineId: string; memberId: string } | null>(null);
  const routineWrites = useRoutineWrites();
  // The members' habits, logged on today or a day up to 30 back that someone forgot (RWD-6, #1052), as they stood on
  // the day shown, with the logs still waiting folded in.
  const weekStart = household.data?.weekStart ?? 0;
  const habitDay =
    Temporal.PlainDate.compare(day, today) <= 0 &&
    Temporal.PlainDate.compare(day, today.subtract({ days: HABIT_LOG_DAYS_BACK })) >= 0;
  const habits = useHabitsView(day, today, weekStart);
  // The day's columns, or each member's week holding the day (`?view=week`, #1283).
  const choresView = parseChoresView(params.get(VIEW_PARAM), defaultView);
  const week = weekOf(day, weekStart);
  const inWeek = choresView === "week";
  const habitWrites = useHabitWrites();
  // The chore open in the editor: null for a new one; undefined while none is.
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  // Who may make chores sees the editor's buttons; a display asks for a PIN when they're pressed.
  const mayEdit = canEdit || requestPin !== undefined;
  const choreList = useChores(mayEdit);
  const edit = (choreId: string | null) => {
    const open = () => {
      setEditing(choreId);
    };
    if (canEdit) open();
    else requestPin?.(open);
  };
  // The habit open in its editor, as `editing` is for chores.
  const [editingHabit, setEditingHabit] = useState<string | null | undefined>(undefined);
  const editHabit = (habitId: string | null) => {
    const open = () => {
      setEditingHabit(habitId);
    };
    if (canEdit) open();
    else requestPin?.(open);
  };
  // The routine open in its editor, as `editing` is for chores.
  const [editingRoutine, setEditingRoutine] = useState<string | null | undefined>(undefined);
  const routineList = useRoutines(mayEdit);
  const editRoutine = (routineId: string | null) => {
    const open = () => {
      setEditingRoutine(routineId);
    };
    if (canEdit) open();
    else requestPin?.(open);
  };
  // Home's quick add comes here with `?add=1` for a new chore (DASH-3).
  useAddRequest(() => {
    edit(null);
  });
  const pickerRef = useRef<HTMLInputElement>(null);
  // A chore checked off leaves the open ones for Done, perhaps under another column: the focus follows it (#1397).
  const handoffRef = useFocusHandoff();

  const goTo = (next: Temporal.PlainDate) => {
    const search = new URLSearchParams(params);
    setDateParam(search, next, today);
    const query = search.toString();
    navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
  };
  // The default view leaves the address bare, so a display set to open on the week names `?view=day` for the day.
  const showView = (next: ChoresView) => {
    const search = new URLSearchParams(params);
    if (next === defaultView) search.delete(VIEW_PARAM);
    else search.set(VIEW_PARAM, next);
    const query = search.toString();
    navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
  };
  // On a phone, the app shows one column at a time under its tabs (#1663); wider windows and displays show them all.
  const phone = useIsMobile() && surface === "app";
  const chips = readVisible(params.get(MEMBERS_PARAM));
  const shown = (id: string) =>
    (memberIds === null || memberIds.includes(id)) && (chips === null || chips.has(id));
  const memberOf = (id: string): Member | undefined =>
    members.data?.find((member) => member.id === id);
  // Who may check what, who is credited, and each card's words, shared with Home's chores card (#613).
  const checks = useChoreChecks({
    surface,
    role,
    selfId,
    day,
    today,
    whoIds: (chores?.columns ?? []).map((entry) => entry.memberId).filter(shown),
  });
  // A day after today can't be checked off yet (`mayCheckChores`): its checks and routines' Start stay disabled.
  const notYet = Temporal.PlainDate.compare(day, today) > 0;
  const { mayCheck, slot } = checks;
  const title = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone,
  });
  const DayTitle = surface === "app" ? "h1" : "h2";
  const weekTitle = new Intl.DateTimeFormat(locale, { month: "long", day: "numeric", timeZone });
  const first = week[0] ?? day;
  const last = week[6] ?? day;
  const shownTitle = inWeek
    ? weekTitle.formatRange(
        first.toZonedDateTime(timeZone).epochMilliseconds,
        last.toZonedDateTime(timeZone).epochMilliseconds,
      )
    : title.format(day.toZonedDateTime(timeZone).epochMilliseconds);
  // A week steps a week at a time, and Today counts as shown while the week holds it.
  const step = inWeek ? 7 : 1;
  const showsToday = inWeek ? week.some((entry) => entry.equals(today)) : day.equals(today);

  // A routine step the server refuses is reported by the queue's own notices, so the screen lets its promise go.
  const send = (write: Promise<unknown>) => {
    write.catch(() => undefined);
  };
  const card = (
    occurrence: ChoreOccurrenceShown,
    columnId: string | null,
    onFinished?: () => void,
  ) => (
    <ChoreCard
      key={`${occurrence.choreId}/${occurrence.key}`}
      {...checks.cardProps(occurrence, columnId, onFinished)}
      onOpen={
        mayEdit
          ? () => {
              edit(occurrence.choreId);
            }
          : undefined
      }
      openLabel={t("open", { title: occurrence.title })}
    />
  );
  // A routine's card, at the top of its member's column (CHR-5): its window on now on today makes Start the button
  // to press; step mode opens on it. A day after today leaves Start disabled, as its chores' checks are.
  const routineCard = (routine: RoutineShown, columnId: string, color: Member["color"]) => {
    const total = routine.steps.length;
    const doneCount = routine.completedStepIds.length;
    const complete = routine.completedAt !== null;
    const time = now.toPlainTime();
    const inWindow =
      day.equals(today) &&
      Temporal.PlainTime.compare(time, Temporal.PlainTime.from(routine.windowStart)) >= 0 &&
      Temporal.PlainTime.compare(time, Temporal.PlainTime.from(routine.windowEnd)) < 0;
    return (
      <RoutineCard
        key={routine.routineId}
        name={routine.name}
        progress={t("routine.progress", { done: doneCount, total, until: slot(routine.windowEnd) })}
        complete={complete}
        now={inWindow}
        color={color}
        action={
          complete ? t("routine.see") : doneCount > 0 ? t("routine.keepGoing") : t("routine.start")
        }
        disabled={!mayCheck(columnId)}
        pending={routine.pending === true}
        onOpen={() => {
          setStepping({ routineId: routine.routineId, memberId: columnId });
        }}
      />
    );
  };
  // A habit in its member's column, under the routines: its + logs one more on the day shown, its − takes one off. A
  // day in an earlier period than today's says "that day" or "that week".
  const habitCard = (habit: HabitShown, columnId: string, color: Member["color"]) => {
    const log = (count: number) => {
      send(habitWrites.log(habit, day.toString(), count));
      if (count > habit.dayCount) {
        reportEvent({ name: "habit.logged", fields: { period: habit.period } });
      }
    };
    const rule = { period: habit.period, target: habit.target, weekStart };
    const thisPeriod = periodStart(day, rule).equals(periodStart(today, rule));
    return (
      <HabitCard
        key={habit.id}
        title={habit.title}
        emoji={habit.emoji}
        progress={t(`habit.progress.${habit.period}${thisPeriod ? "" : "Then"}`, {
          count: habit.dayProgress.count,
          target: habit.target,
        })}
        streak={
          habit.streak.current === 0
            ? null
            : t(`habit.streak.${habit.period}`, { count: habit.streak.current })
        }
        met={habit.dayProgress.met}
        color={color}
        canTakeOne={habit.dayCount > 0}
        pending={habit.pending === true}
        disabled={!mayCheck(columnId)}
        onOpen={
          mayEdit
            ? () => {
                editHabit(habit.id);
              }
            : undefined
        }
        addLabel={t("habit.add", { title: habit.title })}
        takeLabel={t("habit.take", { title: habit.title })}
        onAdd={() => {
          log(habit.dayCount + 1);
        }}
        onTake={() => {
          log(Math.max(0, habit.dayCount - 1));
        }}
      />
    );
  };
  const column = (
    key: string,
    name: string,
    color: Member["color"] | null,
    avatar: ReactNode,
    occurrences: readonly ChoreOccurrenceShown[],
    stars: number | null,
    columnId: string | null,
    routines: readonly RoutineShown[] = [],
    counts?: { readonly done: number; readonly total: number },
  ) => {
    // Anyone's column counts every anyone's chore of the day, though one done shows under whoever did it (#1188).
    const done =
      counts?.done ?? occurrences.filter((occurrence) => occurrence.completion !== null).length;
    const total = counts?.total ?? occurrences.length;
    // The member's savings goal, beside their balance (RWD-5); anyone's column has none.
    const goal = columnId === null ? undefined : chores?.goals[columnId];
    const columnHabits =
      habitDay && columnId !== null
        ? (habits ?? []).filter((habit) => habit.memberId === columnId && habit.active)
        : [];
    // A column with nothing on the day says so, rather than showing only "0 / 0" over an empty box (#1403). Anyone's
    // counts chores done under others' names, so it's never empty while it has any.
    const empty =
      total === 0 && routines.length === 0 && columnHabits.length === 0
        ? t(day.equals(today) ? "nothingToday" : "nothingThatDay")
        : null;
    // Doing the column's last open chore celebrates over the column (CHR-3, THM-2).
    const finishes = () => {
      celebrate(key, name);
    };
    return (
      <DayColumn
        key={key}
        occurrences={occurrences}
        card={(occurrence, lastOpen) => card(occurrence, columnId, lastOpen ? finishes : undefined)}
        before={
          columnId !== null &&
          color !== null && (
            <>
              {routines.map((routine) => routineCard(routine, columnId, color))}
              {columnHabits.map((habit) => habitCard(habit, columnId, color))}
            </>
          )
        }
        name={name}
        color={color}
        avatar={avatar}
        stars={!pointsOn || stars === null ? null : t("stars", { count: stars })}
        goal={
          pointsOn && stars !== null && goal !== undefined ? (
            <GoalProgress title={goal.title} balance={stars} cost={goal.cost} />
          ) : undefined
        }
        done={done}
        total={total}
        empty={empty}
        progressLabel={t("progress", { done, total })}
        doneHeading={t("done")}
        overlay={
          celebrating?.column === key && (
            <Celebration
              kind={celebrating.kind}
              onDone={() => {
                setCelebrating(null);
              }}
            />
          )
        }
        className="flex-1"
      />
    );
  };

  // The day's columns shown, in order: each member's, then Anyone's at the end while the day has anyone's chores
  // (SPEC Section 8.5), side by side or, on a phone, one at a time under a tab each.
  const shownColumns =
    placed === undefined
      ? []
      : [
          ...placed.columns
            .filter((entry) => shown(entry.memberId))
            .map((entry) => {
              const member = memberOf(entry.memberId);
              return {
                key: entry.memberId,
                member,
                element: column(
                  entry.memberId,
                  member?.name ?? "",
                  member?.color ?? null,
                  member === undefined ? null : (
                    <MemberAvatar
                      name={member.name}
                      color={member.color}
                      emoji={member.avatarEmoji}
                      buddy={member.buddyId ?? null}
                      photoUrl={member.avatarUrl}
                      decorative
                    />
                  ),
                  entry.occurrences,
                  placed.balances[entry.memberId] ?? 0,
                  entry.memberId,
                  entry.routines,
                ),
              };
            }),
          ...(placed.anyoneTotal > 0
            ? [
                {
                  key: ANYONE_TAB,
                  member: undefined,
                  element: column(
                    ANYONE_TAB,
                    t("anyone"),
                    null,
                    <span
                      aria-hidden
                      className="flex size-9 items-center justify-center rounded-full bg-surface text-text-muted"
                    >
                      ★
                    </span>,
                    placed.anyone,
                    null,
                    null,
                    [],
                    { done: placed.anyoneDone, total: placed.anyoneTotal },
                  ),
                },
              ]
            : []),
        ];
  // A phone's tabs: a member's for each member's column, then Anyone's. The tab shown is the address's choice, else
  // the signed-in member's own, else the first (`shownColumn`).
  const tabMembers = shownColumns.flatMap((entry) =>
    entry.member === undefined ? [] : [entry.member],
  );
  const anyoneTab = shownColumns.some((entry) => entry.key === ANYONE_TAB);
  const chosenColumn = shownColumn(params.get(COLUMN_PARAM), selfId, [
    ...tabMembers.map((member) => member.id),
    ...(anyoneTab ? [ANYONE_TAB] : []),
  ]);
  const chooseColumn = (key: string) => {
    const search = new URLSearchParams(params);
    search.set(COLUMN_PARAM, key);
    navigate(`${window.location.pathname}?${search.toString()}`, { replace: true });
  };

  // The chore open in the editor, once it has loaded; both views show it.
  const editor = (
    <DialogPresence>
      {editing !== undefined &&
        (editing === null || choreList.data?.some((chore) => chore.id === editing) === true) && (
          <ChoreEditor
            key={editing ?? "new"}
            chore={choreList.data?.find((chore) => chore.id === editing) ?? null}
            members={(members.data ?? []).filter(
              (member) => member.active && member.role !== "contributor",
            )}
            canDelete={canDelete}
            onClose={() => {
              setEditing(undefined);
            }}
          />
        )}
    </DialogPresence>
  );
  const routineEditor = (
    <DialogPresence>
      {editingRoutine !== undefined &&
        (editingRoutine === null ||
          routineList.data?.some((routine) => routine.id === editingRoutine) === true) && (
          <RoutineEditor
            key={editingRoutine ?? "new"}
            routine={routineList.data?.find((routine) => routine.id === editingRoutine) ?? null}
            members={(members.data ?? []).filter(
              (member) => member.active && member.role !== "contributor",
            )}
            canDelete={canDelete}
            onClose={() => {
              setEditingRoutine(undefined);
            }}
          />
        )}
    </DialogPresence>
  );
  const habitEditor = (
    <DialogPresence>
      {editingHabit !== undefined &&
        (editingHabit === null || habits?.some((habit) => habit.id === editingHabit) === true) && (
          <HabitEditor
            key={editingHabit ?? "new"}
            habit={habits?.find((habit) => habit.id === editingHabit) ?? null}
            members={(members.data ?? []).filter(
              (member) => member.active && member.role !== "contributor",
            )}
            canDelete={canDelete}
            onClose={() => {
              setEditingHabit(undefined);
            }}
          />
        )}
    </DialogPresence>
  );
  // The Points page is the app's, for whoever may change chores, while points are on (RWD-2).
  const pointsPage = surface === "app" && canEdit && pointsOn;
  if (view[0] === "points" && pointsPage) return <PointsPage />;
  // The History page is the app's too, for whoever may change chores (CHR-6).
  const historyPage = surface === "app" && canEdit;
  if (view[0] === "history" && historyPage) return <HistoryPage />;
  // The weekly recap is everyone's, on both surfaces (RWD-7).
  if (view[0] === "recap") return <RecapPage surface={surface} memberIds={memberIds} />;
  if (view[0] === "all") {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <AllChores surface={surface} onOpen={mayEdit ? edit : undefined} />
        <RoutineList
          onOpen={mayEdit ? editRoutine : undefined}
          onAdd={
            mayEdit
              ? () => {
                  editRoutine(null);
                }
              : undefined
          }
        />
        <HabitList
          onOpen={mayEdit ? editHabit : undefined}
          onAdd={
            mayEdit
              ? () => {
                  editHabit(null);
                }
              : undefined
          }
        />
        {editor}
        {routineEditor}
        {habitEditor}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton
          label={inWeek ? t("week.previous") : t("previous")}
          variant="outline"
          onClick={() => {
            goTo(day.subtract({ days: step }));
          }}
        >
          <ChevronLeftIcon />
        </IconButton>
        <Button
          variant={showsToday ? "default" : "outline"}
          onClick={() => {
            goTo(today);
          }}
        >
          {t("today")}
        </Button>
        <IconButton
          label={inWeek ? t("week.next") : t("next")}
          variant="outline"
          onClick={() => {
            goTo(day.add({ days: step }));
          }}
        >
          <ChevronRightIcon />
        </IconButton>
        {/* The day's title picks a day: the platform's own date picker, opened from the button. It's the page's h1 in
            the app; a display's header holds its h1, so there it's an h2, as To-dos' title is (#1401). A flex box, so
            the button sits in it with no line box's baseline gap under it. */}
        <DayTitle className="flex">
          <Button
            variant="ghost"
            className="text-title"
            aria-label={t("pick", { day: shownTitle })}
            onClick={() => pickerRef.current?.showPicker()}
          >
            {shownTitle}
          </Button>
        </DayTitle>
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden
          className="sr-only"
          value={day.toString()}
          onChange={(event) => {
            const picked = parseDateParam(event.target.value);
            if (picked !== null) goTo(picked);
          }}
        />
        <SegmentedControl
          label={t("view.label")}
          value={choresView}
          onValueChange={showView}
          options={[
            { value: "day", label: t("view.day") },
            { value: "week", label: t("view.week") },
          ]}
          className="w-max"
        />
        {/* The pages and Add chore wrap as one group, so on a phone they stay together instead of splitting between
            the right edge and the next row. */}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              openPage(screenPath(surface, "chores", "all"));
            }}
          >
            <ListIcon />
            {t("allChores")}
          </Button>
          {pointsOn && (
            <Button
              variant="outline"
              className="relative"
              aria-label={tabName(t("rewardsPage"), rewardsBadge)}
              onClick={() => {
                openPage(screenPath(surface, "chores", "rewards"));
              }}
            >
              <GiftIcon />
              {t("rewardsPage")}
              <TabCount badge={rewardsBadge} />
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              openPage(screenPath(surface, "chores", "recap"));
            }}
          >
            <CalendarRangeIcon />
            {t("recapPage")}
          </Button>
          {pointsPage && (
            <Button
              variant="outline"
              onClick={() => {
                openPage(screenPath(surface, "chores", "points"));
              }}
            >
              <StarIcon />
              {t("pointsPage")}
            </Button>
          )}
          {historyPage && (
            <Button
              variant="outline"
              onClick={() => {
                openPage(screenPath(surface, "chores", "history"));
              }}
            >
              <HistoryIcon />
              {t("historyPage")}
            </Button>
          )}
          {mayEdit && (
            <Button
              onClick={() => {
                edit(null);
              }}
            >
              <PlusIcon />
              {t("add")}
            </Button>
          )}
        </div>
      </div>
      {/* Who may change chores decides what waits for approval: an adult, or a display behind a PIN. */}
      {mayEdit && <ApprovalQueue canDecide={canEdit} requestPin={requestPin} />}
      {notYet && !inWeek && <p className="text-body text-text-muted">{t("notYet")}</p>}
      {inWeek ? (
        <ChoresWeek
          surface={surface}
          role={role}
          selfId={selfId}
          days={week}
          today={today}
          timeZone={timeZone}
          shown={shown}
          phone={phone}
          chosen={params.get(COLUMN_PARAM)}
          onChoose={chooseColumn}
          onOpen={mayEdit ? edit : undefined}
        />
      ) : placed === undefined ? (
        !offlineDay && loading ? (
          // One member's column on a phone, or the columns side by side.
          phone ? (
            <LoadingRows label={t("loading")} circle />
          ) : (
            <LoadingColumns label={t("loading")} />
          )
        ) : (
          <p role="status" className="text-body text-text-muted">
            {offlineDay ? t("offlineDay") : t("unavailable")}
          </p>
        )
      ) : phone ? (
        // On a phone, one column at a time, chosen from a tab per column (#1663): the panel scrolls the column, and a
        // chore checked off into a column not shown hands the focus on within it.
        chosenColumn !== undefined && (
          <ColumnTabs
            label={t("whose")}
            members={tabMembers}
            anyoneLabel={anyoneTab ? t("anyone") : undefined}
            value={chosenColumn}
            onValueChange={chooseColumn}
            panelRef={handoffRef}
          >
            {shownColumns.find((entry) => entry.key === chosenColumn)?.element}
          </ColumnTabs>
        )
      ) : (
        // One column per member, at least 260 px each, scrolling sideways when they don't fit (SPEC Section 8.5).
        <div
          ref={handoffRef}
          role="region"
          aria-label={t("title")}
          tabIndex={0}
          className="flex min-h-0 flex-1 items-start gap-4 overflow-auto rounded-xl pb-2 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {shownColumns.map((entry) => entry.element)}
        </div>
      )}
      <p role="status" className="sr-only">
        {celebrating === null ? "" : t("allDone", { name: celebrating.name })}
      </p>
      {editor}
      {habitEditor}
      <DialogPresence>
        {(() => {
          // Step mode reads the routine from the day as shown, so each step marked shows at once.
          const member = stepping === null ? undefined : memberOf(stepping.memberId);
          const routine = chores?.columns
            .find((entry) => entry.memberId === stepping?.memberId)
            ?.routines.find((entry) => entry.routineId === stepping?.routineId);
          if (member === undefined || routine === undefined) return null;
          return (
            <RoutineMode
              routine={routine}
              member={member}
              until={slot(routine.windowEnd)}
              showPoints={pointsOn}
              onMark={(stepId, done) => {
                send(routineWrites.mark(routine, day.toString(), stepId, done));
              }}
              onClose={() => {
                setStepping(null);
              }}
            />
          );
        })()}
      </DialogPresence>
      {checks.whoDialog}
    </div>
  );
}
