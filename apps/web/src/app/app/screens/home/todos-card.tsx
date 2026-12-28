// todos-card.tsx: Home's to-dos card: the overdue to-dos and today's, or the undated ones when nothing is due, or on a
// large card every open to-do under its due heading with an add row; each checkable where the surface allows.
"use client";

import { itemAssignees } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { shownMembers } from "@/app/display/meals-choice";
import { allTodos, homeTodos, type PanelTodo } from "@/app/display/todos-choice";
import { DashboardCard } from "@/components/dashboard";
import { LoadingLines } from "@/components/loading-skeletons";
import { useCardColumns, useCardRows } from "@/components/dashboard-grid";
import { ListItemRow } from "@/components/lists/list-item-row";
import { assignable, rowPeople } from "@/components/lists/row-people";
import { MovingRow } from "@/components/moving-row";
import { WhoDialog } from "@/components/who-dialog";
import type { Surface } from "@/lib/navigation";
import { useListBoardView, type ListItemView } from "@/lib/offline-lists";
import { useListWrites } from "@/lib/offline-writes-lists";
import { useHousehold, useMembers } from "@/lib/queries";
import { useLeaving } from "@/lib/use-leaving";
import { useNow } from "@/lib/use-now";
import { reportEvent } from "@/lib/reports";
import { listItemEvent } from "@/lib/report-events";
import { cn } from "@/lib/utils";
import { MEMBERS_PARAM, readVisible } from "../../header";
import { sectionChip, type DueSection } from "../todos/sections";
import { TodoAdd } from "../todos/todo-add";
import { doneByWords, whoChoices } from "../todos/who";
import { cutTo, fitGroups, todosLarge, todosShown, type ItemGroup } from "./capacity";
import { cardPath } from "./cards";
import { useBoxRoom } from "./use-box-room";

/** A due heading over its to-dos, as the card draws one. */
const HEADING = "mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase";

/** A row's own room: a little above and below on a narrow card, where a due day under one title met the next (#2052). */
const ROW = "@max-[25rem]:py-0.5";

/** The "+N more" line under the to-dos. */
const MORE = "px-2 pt-1 text-body font-semibold text-text-muted";

/**
 * A heading's, a row's, and the "+N more" line's heights, from the probe, each part in a box of its own that holds its
 * margins (`flow-root`).
 *
 * @param probe - The probe: a heading, a row, and the line, each marked with `data-probe`.
 * @returns Their heights.
 */
function todoSizes(probe: HTMLElement): {
  readonly heading: number;
  readonly row: number;
  readonly more: number;
} {
  const height = (part: string) =>
    probe.querySelector(`[data-probe="${part}"]`)?.getBoundingClientRect().height ?? 0;
  return { heading: height("heading"), row: height("row"), more: height("more") };
}

/**
 * A due heading's key, the same for the same heading from render to render.
 *
 * @param section - The heading.
 * @returns Its kind, and its day for a day's own.
 */
function sectionKey(section: DueSection<PanelTodo>): string {
  return `${section.kind}-${section.date?.toString() ?? ""}`;
}

/**
 * The to-dos card (DASH-1): what the Today panel's to-dos section lists (`todaysTodos`: overdue, then today's, a to-do
 * for no one counting as everyone's), or, when nothing is due, the to-dos with no due date (`homeTodos`, #616), each
 * with everyone it is for.
 *
 * Large (`todosLarge`, #1816), it lists every open to-do for the members on screen under the To-dos page's due
 * headings (`allTodos`), stacked too, and how many are open beside its title; as many as fit the box under its add row
 * (`fitGroups` over what `useBoxRoom` measures on Home's grid, or the rows' estimate stacked), then "+N more"; and
 * To-dos' own add row leads it (`TodoAdd`: the text, then once something is typed the list, the default first, who
 * it's for, starting on the signed-in member or a display's one chosen chip, and a day), queued as To-dos' add is
 * (`useListWrites`), behind a display's own toggle or a PIN.
 *
 * @param props - The surface, the members it shows, and the right to check.
 * @param props.surface - The app or a display.
 * @param props.memberIds - The members a display shows, or null for everyone; a display's header chips narrow them.
 * @param props.canEdit - Whether a check is written at once: list writes, which a display has through its own toggle
 *   or a PIN (MEM-1).
 * @param props.requestPin - On a display without that toggle, asks for a PIN before the check.
 * @param props.selfId - The signed-in member in the app, whom a to-do added on a large card is for at first.
 */
export function TodosCard({
  surface,
  memberIds,
  canEdit,
  requestPin,
  selfId,
}: {
  readonly surface: Surface;
  readonly memberIds: readonly string[] | null;
  readonly canEdit: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly selfId?: string;
}) {
  const t = useTranslations("app.home.todos");
  const cards = useTranslations("app.home.cards");
  const due = useTranslations("app.lists.due");
  const locale = useLocale();
  const household = useHousehold();
  // The household's wall clock, moving each minute, as the To-dos page's headings do.
  const now = useNow(household.data?.timezone ?? "UTC").toPlainDateTime();
  const hourCycle = household.data?.timeFormat === "h24" ? "h24" : "h12";
  const { lists, isPending: listsPending } = useListBoardView();
  const members = useMembers();
  const writes = useListWrites();
  const params = useSearchParams();
  const chips = readVisible(params.get(MEMBERS_PARAM));
  const shown = shownMembers(memberIds, chips);
  const rowsHigh = useCardRows("todos");
  const large = todosLarge(useCardColumns("todos"), rowsHigh);
  const headingWords = useTranslations("app.todos.headings");
  const { fitRef, probeRef, measured } = useBoxRoom(todoSizes);
  const words = {
    yesterday: due("yesterday"),
    today: due("today"),
    tomorrow: due("tomorrow"),
    // Under the Overdue heading a large card has, the day alone.
    overdue: (when: string) => (large ? when : due("overdue", { when })),
  };
  const todoLists = (lists ?? []).filter((list) => list.type === "todo");
  // A row names its list only where there are several to tell apart (#2052).
  const manyLists = todoLists.length > 1;
  const { undated, sections: today } = homeTodos(lists ?? [], now, shown);
  // A large card lists every open to-do under its heading (#1816); a small one today's, as before.
  const sections = large ? allTodos(lists ?? [], now, shown) : today;
  const headingOf = (section: DueSection<PanelTodo>) =>
    section.kind === "day"
      ? (section.date?.toLocaleString(locale, { weekday: "long" }) ?? "")
      : headingWords(section.kind);
  // Each row carries its heading, so one whose last to-do is leaving keeps its words until it has gone.
  const placedOf = (section: DueSection<PanelTodo>) =>
    section.items.map((todo) => ({
      todo,
      chip: sectionChip(todo, section.kind, now.toPlainDate(), locale, hourCycle, words),
      group: sectionKey(section),
      heading: headingOf(section),
      overdue: section.kind === "overdue",
    }));
  const todos = sections.flatMap(placedOf);
  // Small: as many as the card's rows hold, two to a row (#1799). Large: the headings and rows that fit the box under
  // the add row, measured on Home's grid, or the rows' estimate stacked. The rest are "+N more".
  const small = cutTo(todos, todosShown(rowsHigh));
  const groups: ItemGroup<(typeof todos)[number]>[] = sections.map((section) => ({
    key: sectionKey(section),
    items: placedOf(section),
  }));
  const fitted = fitGroups(
    large ? groups : [],
    measured === null
      ? { room: todosShown(rowsHigh), row: 1, heading: 0, more: 0 }
      : { room: measured.room, ...measured.probe },
    measured !== null,
  );
  const listed = large ? fitted.groups.flatMap((group) => group.items) : small.shown;
  const more = large ? fitted.more : small.more;
  // A to-do checked here stays for its exit, shown as it is now (checked), before the rows below close up (#693).
  const rows = useLeaving(listed, (row) => row.todo.id);
  // Back into their headings, in order, leaving rows with theirs.
  const rowGroups: { key: string; rows: (typeof rows)[number][] }[] = [];
  for (const row of rows) {
    const last = rowGroups.at(-1);
    if (last?.key === row.item.group) last.rows.push(row);
    else rowGroups.push({ key: row.item.group, rows: [row] });
  }
  // The add row (#1816): To-dos' own, on a large card, wherever a to-do can be written (at once, or after a PIN).
  const addFor = assignable(members.data ?? []).filter(
    (member) => shown === null || shown.includes(member.id),
  );
  const onlyChip = chips !== null && chips.size === 1 ? [...chips][0] : undefined;
  const whose = selfId ?? onlyChip ?? null;
  const canAdd = large && todoLists.length > 0 && (canEdit || requestPin !== undefined);
  const home = useTranslations("app.home");
  const latest = new Map(
    (lists ?? []).flatMap((list) => list.items.map((item) => [item.id, item] as const)),
  );
  // A to-do whose check was held, while its picker is open (#702); the pick is a check, behind any PIN as a tap's is.
  const [choosing, setChoosing] = useState<ListItemView | null>(null);
  const it = useTranslations("app.lists.item");
  // A write the server refuses is reported by the queue's own notices, so the card lets its promise go.
  const check = (run: () => Promise<unknown>) => {
    const go = () => {
      run().catch(() => undefined);
    };
    if (canEdit) go();
    else requestPin?.(go);
  };
  return (
    <DashboardCard
      title={cards("todos")}
      detail={
        large
          ? todos.length > 0
            ? t("open", { count: todos.length })
            : undefined
          : undated && todos.length > 0
            ? t("undated")
            : t("detail")
      }
      href={cardPath(surface, "todos")}
    >
      {canAdd && (
        <TodoAdd
          lists={todoLists}
          open={undefined}
          members={addFor}
          whose={whose}
          today={now.toPlainDate()}
          weekStart={household.data?.weekStart ?? 0}
          inCard
          onAdd={(listId, todo) => {
            reportEvent(listItemEvent("quick-add", "todo"));
            check(() =>
              writes.addItem(listId, {
                ...todo,
                assigneeIds: [...todo.assigneeIds],
                quantity: null,
                unit: null,
              }),
            );
          }}
        />
      )}
      {/* The to-dos' room, measured from here to the box's foot on a large card (its previous sibling the add row);
          the hidden probe gives a heading's, a row's, and the "+N more" line's heights as drawn, clipped so it never
          adds empty scroll. */}
      <div ref={fitRef} className="@container relative flex flex-col overflow-hidden">
        {large && (
          <div
            ref={probeRef}
            aria-hidden
            inert
            className="pointer-events-none invisible absolute inset-x-0 top-0"
          >
            <div data-probe="heading" className="flow-root">
              <h3 className={HEADING}>{headingWords("today")}</h3>
            </div>
            <div data-probe="row" className="flow-root">
              <div className={ROW}>
                <ListItemRow
                  text={headingWords("today")}
                  checked={false}
                  color="teal"
                  list={manyLists ? headingWords("today") : undefined}
                  onCheckedChange={() => undefined}
                />
              </div>
            </div>
            <div data-probe="more" className="flow-root">
              <p className={MORE}>{home("more", { count: 1 })}</p>
            </div>
          </div>
        )}
        {lists === undefined && listsPending ? (
          <LoadingLines label={t("loading")} />
        ) : rows.length === 0 ? (
          <p className="text-body text-text-muted">{t(large ? "allDone" : "empty")}</p>
        ) : (
          rowGroups.map((group) => (
            // A heading whose last to-do is leaving collapses with it, as on the To-dos page.
            <MovingRow
              key={group.key}
              motion={
                group.rows.every(({ motion }) => motion === "leaving") ? "leaving" : "staying"
              }
            >
              <div
                role={large ? "group" : undefined}
                aria-labelledby={large ? `home-todos-${group.key}` : undefined}
                className="flex flex-col"
              >
                {large && (
                  <h3
                    id={`home-todos-${group.key}`}
                    className={cn(
                      HEADING,
                      group.rows[0]?.item.overdue === true && "text-member-coral-ink",
                    )}
                  >
                    {group.rows[0]?.item.heading}
                  </h3>
                )}
                <ul className="flex flex-col">
                  {group.rows.map(({ item: { todo: placed, chip }, motion }) => {
                    const todo = { ...placed, ...latest.get(placed.id) };
                    const people = rowPeople(itemAssignees(todo), members.data);
                    return (
                      <li key={todo.id}>
                        <MovingRow motion={motion}>
                          <div className={ROW}>
                            <ListItemRow
                              burst
                              text={todo.text}
                              checked={todo.checked}
                              color={todo.list.color}
                              list={manyLists ? todo.list.name : undefined}
                              due={chip}
                              note={todo.note}
                              assignees={people}
                              pending={todo.pending === true}
                              disabled={!canEdit && requestPin === undefined}
                              onCheckedChange={(checked) => {
                                check(() => writes.updateItem(todo, { checked }));
                              }}
                              onHold={
                                canEdit || requestPin !== undefined
                                  ? () => {
                                      setChoosing(todo);
                                    }
                                  : undefined
                              }
                              doneBy={doneByWords(
                                members.data?.find((member) => member.id === todo.checkedBy)
                                  ?.name ?? null,
                                todo.checkedAt,
                                {
                                  today: now.toPlainDate(),
                                  timeZone: household.data?.timezone ?? "UTC",
                                  locale,
                                  hourCycle,
                                },
                              )}
                            />
                          </div>
                        </MovingRow>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </MovingRow>
          ))
        )}
        {more > 0 && <p className={MORE}>{home("more", { count: more })}</p>}
      </div>
      <WhoDialog
        open={choosing !== null}
        onOpenChange={(next) => {
          if (!next) setChoosing(null);
        }}
        title={it("who")}
        members={whoChoices(members.data ?? [], choosing === null ? [] : itemAssignees(choosing))}
        nobody={it("nobody")}
        onPick={(memberId) => {
          if (choosing !== null) {
            const todo = choosing;
            check(() => writes.updateItem(todo, { checked: true, checkedBy: memberId }));
          }
          setChoosing(null);
        }}
      />
    </DashboardCard>
  );
}
