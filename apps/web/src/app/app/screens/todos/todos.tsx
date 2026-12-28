// todos.tsx: the To-dos screen, shared with the display: every to-do list's unchecked to-dos under due headings, or one
// list's at /todos/<id> (chosen from a panel or chips), then the done ones, with quick add, menus, and the list editor.
"use client";

import { itemAssignees, type ListType } from "@app/shared";
import {
  ArrowLeftIcon,
  EllipsisIcon,
  EllipsisVerticalIcon,
  MessageCircleIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  UserCheckIcon,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DialogPresence } from "@/components/dialog-presence";
import { IconButton } from "@/components/icon-button";
import { CheckedSection } from "@/components/lists/checked-section";
import { ListItemRow } from "@/components/lists/list-item-row";
import { MovingRow } from "@/components/moving-row";
import { WhoDialog } from "@/components/who-dialog";
import { assignable, rowPeople } from "@/components/lists/row-people";
import { TodoListChips, TodoListPanel } from "@/components/todos/list-picker";
import { PersonChips } from "@/components/todos/person-chips";
import { LoadingRows } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useListBoardView, type ListItemView, type ListView } from "@/lib/offline-lists";
import { useDeleteList, useListWrites } from "@/lib/offline-writes-lists";
import { useHousehold, useMembers } from "@/lib/queries";
import { LAST_CONTROL } from "@/lib/focus-handoff";
import { rowControl, useFocusHandoff } from "@/lib/use-focus-handoff";
import { useLeaving } from "@/lib/use-leaving";
import { useNow } from "@/lib/use-now";
import { useDocumentTitle } from "@/lib/document-title";
import { reportEvent } from "@/lib/reports";
import { listItemEvent } from "@/lib/report-events";
import { ConfirmDialog } from "../family/dialogs";
import { ItemComments } from "../lists/item-comments";
import { ItemEditor } from "../lists/item-editor";
import { ListEditor } from "../lists/list-editor";
import { listChoices } from "./choices";
import { dueSections, sectionChip, type DueSection } from "./sections";
import { TodoAdd } from "./todo-add";
import { doneByWords, whoChoices } from "./who";
import { todosOf, WHOSE_PARAM, whoseFrom, whoseParam } from "./whose";

/** The Done section's key, for its own motion. */
const DONE_SECTION = "done";

/** A to-do with the list it is on. */
type Todo = ListItemView & { readonly list: ListView };

/**
 * An address within To-dos that keeps the person chosen, as every move within the page does.
 *
 * @param surface - The app or a display.
 * @param kept - The address's `?member=`, or null without one.
 * @param segments - The view's segments: none, a list's id, and `edit` or `new`.
 * @returns The path, with its query.
 */
function todosPath(surface: Surface, kept: string | null, ...segments: string[]): string {
  const query = kept === null ? "" : `?${new URLSearchParams({ [WHOSE_PARAM]: kept }).toString()}`;
  return `${screenPath(surface, "todos", ...segments)}${query}`;
}

export interface TodosScreenProps {
  readonly surface: Surface;
  /** Whether to-dos and to-do lists can be changed without a PIN (`lists.write`; a display's `editLists`). */
  readonly canEdit: boolean;
  /** Whether a to-do list can be deleted without a PIN, which needs an adult (`records.delete`; on a display, a PIN). */
  readonly canManage: boolean;
  /** On a display, asks for a PIN and then runs the write; with it, the controls show even while `canEdit` is false. */
  readonly requestPin?: (then: () => void) => void;
  /**
   * The path's segments under the screen: none for every to-do list, `[id]` for one, `[id, "edit"]` for its editor
   * over it, and `["new"]` for a new list's. Another list's id goes on to Lists, and an id that isn't on the board
   * back to all to-dos.
   */
  readonly view?: readonly string[];
  /**
   * Whether lists are chosen from chips whatever the width, as on a portrait display; otherwise the screen's own width
   * decides between the panel and the chips.
   */
  readonly narrow?: boolean;
  /** The signed-in member, whose own to-dos a phone starts on (LST-8); none on a display, which starts on Everyone. */
  readonly selfId?: string;
  /** The members a display shows (its `visibleMemberIds`), or null for every active member. */
  readonly memberIds?: readonly string[] | null;
}

/**
 * The screen: a title row (the list's name, with All to-dos back and the list's menu, when narrowed; New to-do list),
 * the person chips (`?member=`), the list panel beside the to-dos or, where the screen is narrow, a row of chips, then
 * quick add (for the chosen person, or the people picked), the to-dos under their due headings, each row with its
 * list's name among other lists', its due chip, note, comments, people, and menu (Edit, Comments, Done by…, Delete with
 * Undo), then Done (N). It scrolls within itself, so a display's header and rail stay put.
 *
 * Side effects: queues item creates, changes, deletes, and restores, one clear per list (POST
 * /lists/:id/clear-checked) with Undo restoring them, and list creates and changes from the editor; deletes a list
 * online; replaces the address for an id on another list or none, for an editor's address without the right, and for
 * a person chosen, so Back leaves the page rather than stepping through people.
 */
export function TodosScreen({
  surface,
  canEdit,
  canManage,
  requestPin,
  view = [],
  narrow = false,
  selfId,
  memberIds = null,
}: TodosScreenProps) {
  const t = useTranslations("app.todos");
  const lt = useTranslations("app.lists");
  const due = useTranslations("app.lists.due");
  const locale = useLocale();
  const { lists: board, isPending } = useListBoardView();
  const members = useMembers();
  const household = useHousehold();
  const writes = useListWrites();
  const deleteList = useDeleteList();
  const params = useSearchParams();
  // Where the page starts, decided once as it mounts, so turning a phone or resizing a window never changes whose
  // to-dos show: a phone on the signed-in member's own (LST-8), anything else on Everyone. The screen mounts only in
  // the browser, once the shells have their data, so the query has an answer at once.
  const [startsOnSelf] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 47.98rem)").matches,
  );
  const start = surface === "app" && startsOnSelf ? (selfId ?? null) : null;
  // Those a to-do can be for (not the contributor), and on a display only its visible members, as its header's chips.
  const choosable = members.data === undefined ? undefined : assignable(members.data);
  const people = choosable?.filter((member) => memberIds === null || memberIds.includes(member.id));
  const kept = params.get(WHOSE_PARAM);
  const whose = whoseFrom(
    kept,
    start,
    people === undefined ? undefined : new Set(people.map((member) => member.id)),
  );
  // The to-do in the editor, the one whose comments are open, and the to-do list in the delete dialog.
  const [editing, setEditing] = useState<string | null>(null);
  const [discussing, setDiscussing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ListView | null>(null);
  // The to-do whose check was held, or whose menu's "Done by…" was chosen, while its picker is open (#702); its id stays
  // for the picker's final focus, which comes once `choosing` is cleared.
  const [choosing, setChoosing] = useState<ListItemView | null>(null);
  const choseRef = useRef<string | null>(null);
  const choose = (item: ListItemView) => {
    choseRef.current = item.id;
    setChoosing(item);
  };
  // A to-do checked, cleared, or moved to another heading keeps the keyboard's focus in the list rather than dropping
  // it on the page (WCAG 2.4.3, #1394): on the same to-do where it shows now, else the next, else the title, which
  // takes it from script alone.
  const titleRef = useRef<HTMLHeadingElement>(null);
  const handoffRef = useFocusHandoff(() => titleRef.current);
  // The headings follow the household's wall clock, and move on as it does (LST-8).
  const now = useNow(household.data?.timezone ?? "UTC").toPlainDateTime();
  const hourCycle = household.data?.timeFormat === "h24" ? "h24" : "h12";
  const todoLists = board?.filter((list) => list.type === "todo");
  const creating = view[0] === "new";
  const selected = creating ? undefined : view[0];
  const open = selected === undefined ? undefined : todoLists?.find((list) => list.id === selected);
  const openId = open?.id;
  // A to-do list opened on its own is titled by its name, here and in the browser's tab.
  useDocumentTitle(open?.name);
  const elsewhere: ListType | undefined =
    selected === undefined ? undefined : board?.find((list) => list.id === selected)?.type;
  // An editor's address loaded without the right to change lists, as a display with editLists off before its PIN.
  const barred = (creating || view[1] === "edit") && !canEdit;
  useEffect(() => {
    // Only the board's word moves the address, so an id can't bounce between Lists and To-dos.
    if (selected !== undefined && board !== undefined && openId === undefined) {
      navigate(
        elsewhere === undefined ? todosPath(surface, kept) : screenPath(surface, "lists", selected),
        { replace: true },
      );
    } else if (barred) {
      navigate(openId === undefined ? todosPath(surface, kept) : todosPath(surface, kept, openId), {
        replace: true,
      });
    }
  }, [selected, board, openId, elsewhere, barred, surface, kept]);

  const canWrite = canEdit || requestPin !== undefined;
  const mayManage = canManage || requestPin !== undefined;
  // Runs an action that changes to-dos, or asks for a PIN first where the display isn't allowed to (DSP-4); `manage`
  // is the same for deleting a list, which needs an adult whatever the display's toggles say.
  const guarded = (action: () => void) => {
    if (canEdit) action();
    else requestPin?.(action);
  };
  const manage = (action: () => void) => {
    if (canManage) action();
    else requestPin?.(action);
  };
  // A write the server refuses is reported by the queue's own notices (offline-notices.tsx), so the screen lets its
  // promise go.
  const write = (run: () => Promise<unknown>) => {
    guarded(() => {
      run().catch(() => undefined);
    });
  };

  const shown = open === undefined ? (todoLists ?? []) : [open];
  const todos: Todo[] = todosOf(
    shown.flatMap((list) => list.items.map((item) => ({ ...item, list }))),
    whose,
  );
  // A to-do checked (or moved, or deleted) stays under its heading for its exit, as it last looked there (#693); it
  // shows as it is now, so a checked one shows checked, and it joins Done once its exit is over. Before the loading
  // return below, so the hook runs on every render.
  const unchecked = useLeaving(
    todos.filter((todo) => !todo.checked),
    (todo) => todo.id,
  );
  // Done, last checked first: a to-do joins it once its exit above is over, and grows in there rather than appearing
  // in one frame at the foot of the list (#770), as a chore joins the done ones (useChoreRows). One unchecked leaves it
  // at once, since it comes back among the open ones straight away.
  const exiting = new Set(
    unchecked.filter((row) => row.motion === "leaving").map((row) => row.key),
  );
  const doneRows = useLeaving(
    todos
      .filter((todo) => todo.checked && !exiting.has(todo.id))
      .sort(
        (a, b) => (b.checkedAt?.epochMilliseconds ?? 0) - (a.checkedAt?.epochMilliseconds ?? 0),
      ),
    (todo) => todo.id,
  ).filter((row) => row.motion !== "leaving");
  // The Done section itself grows in when its first to-do joins, rather than its border and heading appearing in one
  // frame with the row hidden in the closed section (#801). Told the board has loaded, the hook takes an empty Done as
  // empty, not as data on its way, so that first to-do counts as joining.
  const doneSection = useLeaving(
    doneRows.length > 0 ? [DONE_SECTION] : [],
    (key) => key,
    todoLists !== undefined,
  ).find((row) => row.motion !== "leaving");

  if (todoLists === undefined) {
    return isPending ? (
      <LoadingRows label={t("loading")} rows={6} circle />
    ) : (
      <p role="status" className="text-body text-text-muted">
        {t("unavailable")}
      </p>
    );
  }

  const listAddress = (id: string | null) =>
    id === null ? todosPath(surface, kept) : todosPath(surface, kept, id);
  const chooseWhose = (id: string | null) => {
    if (id === whose) return;
    const search = new URLSearchParams(params);
    const value = whoseParam(id, start);
    if (value === null) search.delete(WHOSE_PARAM);
    else search.set(WHOSE_PARAM, value);
    const query = search.toString();
    navigate(`${window.location.pathname}${query === "" ? "" : `?${query}`}`, { replace: true });
  };
  const choices = listChoices(todoLists);
  const picker = {
    label: t("which"),
    allLabel: t("all"),
    total: choices.total,
    lists: choices.lists,
    openId: open?.id ?? null,
    onChoose: (id: string | null) => {
      // The page already shown (the pressed All chip, the current link) adds no history entry.
      if (id !== (open?.id ?? null)) navigate(listAddress(id));
    },
  };
  // The to-do in the editor, from every list rather than the to-dos on screen: a change of its people elsewhere can take
  // it out of the chosen person's while it's edited. One deleted elsewhere takes its editor along.
  const everyTodo = todoLists.flatMap((list) => list.items);
  const edited = everyTodo.find((item) => item.id === editing);
  const discussed = everyTodo.find((item) => item.id === discussing);
  const motions = new Map([...unchecked, ...doneRows].map((row) => [row.key, row.motion]));
  const latest = new Map(todos.map((todo) => [todo.id, todo]));
  const sections = dueSections(
    unchecked.map((row) => row.item),
    now,
  );
  // The board orders each list's checked items, last checked first; across lists, by when they were checked.
  const done = doneRows.map((row) => row.item);
  const words = {
    yesterday: due("yesterday"),
    today: due("today"),
    tomorrow: due("tomorrow"),
    overdue: (when: string) => due("overdue", { when }),
  };
  const heading = (section: DueSection<Todo>) => {
    if (section.kind === "overdue") return t("headings.overdue");
    if (section.kind === "later") return t("headings.later");
    if (section.kind === "none") return t("headings.none");
    if (section.kind === "today") return t("headings.today");
    if (section.kind === "tomorrow") return t("headings.tomorrow");
    return section.date?.toLocaleString(locale, { weekday: "long" }) ?? "";
  };
  const clear = () => {
    write(async () => {
      // One clear per list, of the ids on screen, so a to-do checked while this runs stays. The items go into the
      // queue as the board's own, without the screen's copy of their list.
      const byList = new Map<string, ListItemView[]>();
      for (const { list, ...item } of done) {
        byList.set(list.id, [...(byList.get(list.id) ?? []), item]);
      }
      await Promise.all(
        [...byList].map(([listId, items]) =>
          writes.clearChecked(
            listId,
            items.map((item) => item.id),
          ),
        ),
      );
      toast(t("cleared", { count: done.length }), {
        action: {
          label: t("undo"),
          onClick: () => {
            for (const [listId, items] of byList) {
              writes.restoreItems(listId, items).catch(() => undefined);
            }
          },
        },
      });
    });
  };
  const deleteItem = (item: ListItemView) => {
    write(async () => {
      await writes.deleteItem(item);
      // Undo queues a restore, which puts the to-do back where it was (LST-3).
      toast(lt("item.deleted", { text: item.text }), {
        duration: 6000,
        action: {
          label: t("undo"),
          onClick: () => {
            writes.restoreItems(item.listId, [item]).catch(() => undefined);
          },
        },
      });
    });
  };

  const itemMenu = (item: ListItemView) => (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={lt("item.menu", { text: item.text })}
            className="text-text-muted"
          />
        }
      >
        <EllipsisVerticalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              guarded(() => {
                setEditing(item.id);
              });
            }}
          >
            <PencilIcon />
            {lt("item.edit")}
          </DropdownMenuItem>
          {(surface === "app" || (item.comments ?? []).length > 0) && (
            // A display only shows them: a comment has an author, and nobody is signed in there (LST-13).
            <DropdownMenuItem
              onClick={() => {
                setDiscussing(item.id);
              }}
            >
              <MessageCircleIcon />
              {lt((item.comments ?? []).length === 0 ? "comments.add" : "comments.open")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => {
              guarded(() => {
                choose(item);
              });
            }}
          >
            <UserCheckIcon />
            {lt("item.doneBy")}
          </DropdownMenuItem>
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              deleteItem(item);
            }}
          >
            <Trash2Icon />
            {lt("item.delete")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const listMenu = (list: ListView) => (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={lt("menu", { name: list.name })} />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              guarded(() => {
                navigate(todosPath(surface, kept, list.id, "edit"));
              });
            }}
          >
            <PencilIcon />
            {lt("edit")}
          </DropdownMenuItem>
          {mayManage && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => {
                // Deleting needs an adult (records.delete), so a display asks for a PIN whatever its toggles say.
                manage(() => {
                  setDeleting(list);
                });
              }}
            >
              <Trash2Icon />
              {lt("delete")}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const row = (placed: Todo, chip: { readonly text: string; readonly overdue: boolean } | null) => {
    const motion = motions.get(placed.id);
    // The board's own item, without the screen's copy of its list, is what the writes queue.
    const { list, ...item } = latest.get(placed.id) ?? placed;
    return (
      <li key={item.id}>
        <MovingRow motion={motion ?? "staying"} focusKey={item.id}>
          <ListItemRow
            burst
            text={item.text}
            checked={item.checked}
            color={list.color}
            // Among several lists' to-dos, each names its own; one list's page needs no reminder.
            list={open === undefined ? list.name : undefined}
            due={chip}
            note={item.note}
            assignees={rowPeople(itemAssignees(item), members.data)}
            pending={item.pending === true}
            disabled={!canWrite}
            comments={
              item.comments === undefined || item.comments.length === 0
                ? undefined
                : {
                    count: item.comments.length,
                    label: lt("comments.count", {
                      text: item.text,
                      count: item.comments.length,
                    }),
                    onOpen: () => {
                      setDiscussing(item.id);
                    },
                  }
            }
            menu={canWrite ? itemMenu(item) : undefined}
            onCheckedChange={(checked) => {
              write(() => writes.updateItem(item, { checked }));
            }}
            onHold={
              canWrite
                ? () => {
                    guarded(() => {
                      choose(item);
                    });
                  }
                : undefined
            }
            doneBy={doneByWords(
              members.data?.find((member) => member.id === item.checkedBy)?.name ?? null,
              item.checkedAt,
              {
                today: now.toPlainDate(),
                timeZone: household.data?.timezone ?? "UTC",
                locale,
                hourCycle,
              },
            )}
          />
        </MovingRow>
      </li>
    );
  };
  // The app's title is the page's h1; a display's rail names the tab, so its title, when narrowed, is an h2.
  const Title = surface === "app" ? "h1" : "h2";
  const Heading = surface === "app" ? "h2" : "h3";

  return (
    <div className="@container flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-2">
        {open !== undefined && (
          <IconButton
            label={t("all")}
            onClick={() => {
              navigate(listAddress(null));
            }}
          >
            <ArrowLeftIcon />
          </IconButton>
        )}
        {(surface === "app" || open !== undefined) && (
          <Title
            ref={titleRef}
            tabIndex={-1}
            className="rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {open?.name ?? t("title")}
          </Title>
        )}
        {open !== undefined && canWrite && listMenu(open)}
        {canWrite && (
          <Button
            className="ml-auto"
            onClick={() => {
              guarded(() => {
                navigate(todosPath(surface, kept, "new"));
              });
            }}
          >
            <PlusIcon data-icon="inline-start" />
            {t("newList")}
          </Button>
        )}
      </div>
      {todoLists.length > 0 && (people ?? []).length > 0 && (
        <PersonChips
          label={t("whose")}
          everyoneLabel={t("everyone")}
          members={people ?? []}
          selected={whose}
          onSelect={chooseWhose}
        />
      )}
      {todoLists.length > 0 && (
        // Below 56rem of the screen's own width, chips; above it, the panel. The screen is the query container, so the
        // app's sidebar and a display's Today panel count, and on a display rem is its scaled-up 24 px: a 1920×1080
        // one gets the panel until its Today panel is on, a 10-inch one always chips.
        <TodoListChips {...picker} className={narrow ? undefined : "@min-[56rem]:hidden"} />
      )}
      <div className="flex min-h-0 flex-1 gap-5">
        {!narrow && todoLists.length > 0 && (
          <TodoListPanel
            {...picker}
            hrefOf={listAddress}
            className="hidden w-56 shrink-0 overflow-y-auto @min-[56rem]:flex"
          />
        )}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          {canWrite && todoLists.length > 0 && (
            <TodoAdd
              lists={todoLists}
              open={open}
              members={people ?? []}
              whose={whose}
              today={now.toPlainDate()}
              weekStart={household.data?.weekStart ?? 0}
              onAdd={(listId, todo) => {
                reportEvent(listItemEvent("quick-add", "todo"));
                write(() =>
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
          <div
            ref={handoffRef}
            className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-20 [--row-gap:1rem] md:pb-0"
          >
            {todoLists.length === 0 ? (
              <p className="text-body text-text-muted">{t("noLists")}</p>
            ) : sections.length === 0 && done.length === 0 ? (
              <p className="text-body text-text-muted">{t("empty")}</p>
            ) : (
              sections.map((section) => (
                // A heading whose last to-do is leaving collapses with it, rather than vanishing once the row has gone.
                <MovingRow
                  key={section.key}
                  motion={
                    section.items.every((todo) => motions.get(todo.id) === "leaving")
                      ? "leaving"
                      : "staying"
                  }
                >
                  <section aria-label={heading(section)} className="flex flex-col">
                    <Heading
                      className={
                        section.kind === "overdue"
                          ? "px-2 pb-1 text-caption font-extrabold tracking-wide text-member-coral-ink uppercase"
                          : "px-2 pb-1 text-caption font-extrabold tracking-wide text-text-muted uppercase"
                      }
                    >
                      {heading(section)}
                      {section.date !== null && (
                        <>
                          {/* The gap is margin alone, so a screen reader would run the two together. */}
                          <span className="sr-only">, </span>
                          <span className="ml-2 font-semibold tracking-normal normal-case">
                            {section.date.toLocaleString(locale, { day: "numeric", month: "long" })}
                          </span>
                        </>
                      )}
                    </Heading>
                    <ul className="flex flex-col rounded-card bg-surface p-1.5 [--row-gap:0px]">
                      {section.items.map((todo) =>
                        row(
                          todo,
                          sectionChip(
                            todo,
                            section.kind,
                            now.toPlainDate(),
                            locale,
                            hourCycle,
                            words,
                          ),
                        ),
                      )}
                    </ul>
                  </section>
                </MovingRow>
              ))
            )}
            {doneSection !== undefined && done.length > 0 && (
              <MovingRow motion={doneSection.motion}>
                <CheckedSection
                  title={t("done", { count: done.length })}
                  clearLabel={t("clear")}
                  onClear={canWrite ? clear : undefined}
                  focusAfterClear={() => titleRef.current}
                >
                  <ul className="flex flex-col [--row-gap:0px]">
                    {done.map((todo) => row(todo, null))}
                  </ul>
                </CheckedSection>
              </MovingRow>
            )}
          </div>
        </div>
      </div>
      <DialogPresence>
        {canEdit && (creating || (open !== undefined && view[1] === "edit")) && (
          <ListEditor
            // A fresh form for each list.
            key={open?.id ?? "new"}
            list={open}
            lists={board ?? []}
            types={["todo"]}
            onClose={(createdId) => {
              // Back to where the editor was opened from, or on to the list just made; replacing the dialog's own
              // entry, so Back doesn't open it again.
              const id = createdId ?? open?.id;
              navigate(id === undefined ? todosPath(surface, kept) : todosPath(surface, kept, id), {
                replace: true,
              });
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {edited !== undefined && (
          <ItemEditor
            // A fresh form for each to-do.
            key={edited.id}
            item={edited}
            members={choosable ?? []}
            todo
            onSave={(patch) => {
              write(() => writes.updateItem(edited, patch));
            }}
            // The to-do's menu, wherever its row is; the list hands the focus on if the edit takes the row away.
            focusAfter={() => rowControl(document, edited.id, LAST_CONTROL) ?? titleRef.current}
            onClose={() => {
              setEditing(null);
            }}
          />
        )}
      </DialogPresence>
      <DialogPresence>
        {discussed !== undefined && (
          <ItemComments
            key={discussed.id}
            item={discussed}
            surface={surface}
            canComment={surface === "app" && canEdit}
            canDeleteAny={canManage}
            focusAfter={() => rowControl(document, discussed.id, LAST_CONTROL) ?? titleRef.current}
            onClose={() => {
              setDiscussing(null);
            }}
          />
        )}
      </DialogPresence>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
        title={lt("deleteTitle", { name: deleting?.name ?? "" })}
        description={t("deleteDescription")}
        confirmLabel={lt("delete")}
        onConfirm={async () => {
          if (deleting === null) return;
          await deleteList.mutateAsync({ id: deleting.id });
          if (open?.id === deleting.id) navigate(todosPath(surface, kept), { replace: true });
        }}
      />
      <WhoDialog
        open={choosing !== null}
        onOpenChange={(next) => {
          if (!next) setChoosing(null);
        }}
        title={lt("item.who")}
        members={whoChoices(members.data ?? [], choosing === null ? [] : itemAssignees(choosing))}
        nobody={lt("item.nobody")}
        // The to-do's check, wherever it is: a pick checks it, so it may be leaving for Done, from where the list
        // hands the focus on once it has gone. Opened from Done by…, the control focused as it opened was in the
        // to-do's menu, which has closed since.
        finalFocus={() =>
          (choseRef.current === null ? null : rowControl(document, choseRef.current, 0)) ?? true
        }
        onPick={(memberId) => {
          if (choosing !== null) {
            const item = choosing;
            write(() => writes.updateItem(item, { checked: true, checkedBy: memberId }));
          }
          setChoosing(null);
        }}
      />
    </div>
  );
}
