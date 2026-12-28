// lists.tsx: the Lists screen (SPEC Sections 8.7 and 8.11), shared with the display through `surface`.

// Chips for the grocery and generic lists (to-do lists live in To-dos), then the board of list columns on a desktop, or
// one list on a phone; quick add, round checks, aisle groups on grocery lists, drag handles, the checked items folded
// at the bottom with Clear and Undo, each list's menu (Edit, Share, Delete), and each item's (Edit, Comments, Move to
// top, up, or down, Assign, Move to aisle, Delete with Undo). Every write but a list delete and an aisle move is
// queued, so the screen works with no signal. As an item's name is typed, a strip offers checked items to put back and
// products to add: above a display's keyboard, or under the app's field, which chooses from it with the arrow keys.
"use client";

import { itemAssignees, itemName } from "@app/shared";
import {
  ArrowLeftIcon,
  ArrowDownIcon,
  ArrowRightLeftIcon,
  ArrowUpIcon,
  ArrowUpToLineIcon,
  EllipsisIcon,
  EllipsisVerticalIcon,
  GripVerticalIcon,
  MessageCircleIcon,
  PencilIcon,
  PlusIcon,
  Share2Icon,
  PackageIcon,
  Trash2Icon,
  UserRoundIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { BoardColumns } from "@/components/board-columns";
import { Chip } from "@/components/chip";
import { DialogPresence } from "@/components/dialog-presence";
import { CountPill } from "@/components/lists/count-pill";
import { FloatingActionButton } from "@/components/floating-action-button";
import { IconButton } from "@/components/icon-button";
import { CheckedSection } from "@/components/lists/checked-section";
import { ListColumn } from "@/components/lists/list-column";
import { ListItemRow } from "@/components/lists/list-item-row";
import { assignable, rowPeople } from "@/components/lists/row-people";
import { QuickAddRow } from "@/components/lists/quick-add-row";
import { optionId, stepChoice, suggestionKey } from "@/components/lists/suggestion-choice";
import { SuggestionStrip, type SuggestionKind } from "@/components/lists/suggestion-strip";
import { FixedLayer } from "@/components/fixed-layer";
import { SelectField } from "@/components/select-field";
import { LoadingColumns } from "@/components/loading-skeletons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAddRequest } from "@/lib/add-request";
import { LAST_CONTROL } from "@/lib/focus-handoff";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useListBoardView, type ListItemView, type ListView } from "@/lib/offline-lists";
import { useDeleteList, useListWrites } from "@/lib/offline-writes-lists";
import { useListSyncs, useMe, useMembers, useProducts, useRecipes, useStores } from "@/lib/queries";
import { focusRowProps, rowControl } from "@/lib/use-focus-handoff";
import { useFormatQuantity } from "@/lib/use-format-quantity";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { reportEvent } from "@/lib/reports";
import { listItemEvent } from "@/lib/report-events";
import { ConfirmDialog } from "../family/dialogs";
import { AisleDialog } from "./aisle-dialog";
import { layoutList } from "./group";
import { ItemComments } from "./item-comments";
import { ItemEditor } from "./item-editor";
import { ListEditor } from "./list-editor";
import { parseQuickAdd } from "./quick-add";
import { putBackPatch, suggest, suggestProducts } from "./suggest";
import { ShareDialog, shareList, useListText } from "./share-dialog";
import { moveTo } from "./reorder";
import { chooseStore, useStoreChoices } from "./store-choice";
import { useRowDrag } from "./use-row-drag";

/** The element ids of a list's column, its heading (as `ListColumn` derives it), its quick-add field, and its strip. */
const columnId = (listId: string) => `list-${listId}`;
const headingId = (listId: string) => `${columnId(listId)}-heading`;
const inputId = (listId: string) => `list-${listId}-add`;
const listboxId = (listId: string) => `list-${listId}-suggestions`;

/**
 * The Lists screen.
 *
 * @param props - Where the screen is, who may change and delete lists, and the view in the URL.
 * @param props.surface - The app or the display; every path is built for it with `screenPath`.
 * @param props.canEdit - Whether items can be added, checked, and cleared (`lists.write`: everyone but the
 *   contributor in the app; displays with the edit-lists toggle on).
 * @param props.requestPin - On a display, asks for a PIN and runs the action once elevated (DSP-4); with it, the
 *   write controls show even while `canEdit` is false.
 * @param props.canManage - Whether lists can be deleted, grocery items moved to another aisle, and a product given its
 *   store with Always buy here, which change its product (`records.delete` and `activities.write`: admins and adults);
 *   with `requestPin`, they show and ask for a PIN. The default Grocery list is never deleted.
 * @param props.view - The path's segments under the screen: none for the board, `[id]` for a list open full width,
 *   `[id, "edit"]` for its editor over it, and `["new"]` for a new list's. A to-do list's id goes on to To-dos
 *   (LST-8); any other id that isn't on the board goes back to it, and so does an editor's path without `canEdit`
 *   (a display reached it without its PIN).
 * @param props.oneList - Shows one list at a time whatever the width: a display in portrait. Without it, phones
 *   (under 48rem) show one list and wider screens the board.
 */
export function ListsScreen({
  surface,
  canEdit,
  canManage = false,
  requestPin,
  view = [],
  oneList = false,
}: {
  readonly surface: Surface;
  readonly canEdit: boolean;
  readonly canManage?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly view?: readonly string[];
  readonly oneList?: boolean;
}) {
  const t = useTranslations("app.lists");
  const aisles = useTranslations("lists.aisles");
  const { lists: board, isPending } = useListBoardView();
  // To-do lists have a section of their own (LST-8): nothing on Lists shows or picks one.
  const lists = board?.filter((list) => list.type !== "todo");
  const members = useMembers();
  // Who an item can be for, as Assign and the editor offer them: not the contributor, whose app is Photos alone.
  const choosable = assignable(members.data ?? []);
  // Where each list is mirrored (LST-6): the syncs are admins' to read, so only an admin's lists say so.
  const me = useMe();
  const syncs = useListSyncs(surface === "app" && me.data?.member?.role === "admin");
  const syncWords = useTranslations("app.integrations.listSync");
  const products = useProducts();
  // The household's stores, and the one this device shows each grocery list for (LST-9).
  const stores = useStores();
  const storeChoices = useStoreChoices();
  const writes = useListWrites();
  const deleteList = useDeleteList();
  const [deleting, setDeleting] = useState<ListView | null>(null);
  // The item in the editor, the one whose comments are open, and the one being moved to another aisle.
  const [editing, setEditing] = useState<string | null>(null);
  const [discussing, setDiscussing] = useState<string | null>(null);
  const [moving, setMoving] = useState<ListItemView | null>(null);
  // The item last given to the aisle dialog, for its final focus, which comes once `moving` is cleared.
  const movedRef = useRef<ListItemView | null>(null);
  const { drag, handle } = useRowDrag();
  // What is being typed into which list's quick add, and whether its field has the focus, for the suggestion strip
  // (LST-4).
  const [typing, setTyping] = useState<{ listId: string; text: string; focused: boolean } | null>(
    null,
  );
  // The suggestion the app's field has chosen with its arrow keys, by `suggestionKey` (#1394).
  const [chosen, setChosen] = useState<string | null>(null);
  // The list in the share dialog, for a browser without a share sheet (LST-6).
  const [sharing, setSharing] = useState<ListView | null>(null);
  const listText = useListText();
  const formatQuantity = useFormatQuantity();
  const recipes = useRecipes();
  // The recipes an item came from (MEAL-4), named from the box: "from Tacos", or "from Tacos +1" for more.
  const fromRecipes = (ids: readonly string[]) => {
    const first = recipes.data?.find((recipe) => recipe.id === ids[0]);
    return first === undefined
      ? undefined
      : t("fromRecipes", { recipe: first.title, more: ids.length - 1 });
  };
  const wide = useMediaQuery("(min-width: 48rem)") && !oneList;
  // The list a first chip tap scrolled to on the board; a second tap on its chip opens it full width.
  const [focused, setFocused] = useState<string | null>(null);
  const canWrite = canEdit || requestPin !== undefined;
  const mayManage = canManage || requestPin !== undefined;

  const creating = view[0] === "new";
  const selected = creating ? undefined : view[0];
  const open = selected === undefined ? undefined : lists?.find((list) => list.id === selected);
  const missing = lists !== undefined && selected !== undefined && open === undefined;
  // A to-do list's old address: To-dos shows it. Only the board's own word that it is a to-do list sends it there, so
  // an unknown id can't bounce between the two screens.
  const todoList =
    selected === undefined
      ? undefined
      : board?.find((list) => list.id === selected && list.type === "todo");
  // An editor's address loaded without the right to change lists, as a display with editLists off before its PIN.
  const barred = (creating || view[1] === "edit") && !canEdit;
  useEffect(() => {
    // A list deleted elsewhere, or a link to one that never was: back to the board rather than an empty screen.
    if (todoList !== undefined) {
      navigate(screenPath(surface, "todos", todoList.id), { replace: true });
    } else if (missing || barred) navigate(screenPath(surface, "lists"), { replace: true });
  }, [todoList, missing, barred, surface]);

  // Home's quick add asks for an item: the open list's quick-add field takes the focus, once the lists have loaded.
  useAddRequest(() => {
    const target = open ?? lists?.find((list) => list.isDefaultGrocery);
    if (target !== undefined) document.getElementById(inputId(target.id))?.focus();
  }, lists !== undefined);

  if (lists === undefined) {
    return isPending ? (
      <LoadingColumns label={t("loading")} />
    ) : (
      <p className="text-body text-text-muted" role="status">
        {t("unavailable")}
      </p>
    );
  }

  // The list quick add and the phone's one column are about: the open one, else the one scrolled to, else Grocery.
  const current =
    open ??
    lists.find((list) => list.id === focused) ??
    lists.find((list) => list.isDefaultGrocery) ??
    lists[0];
  const shown = open !== undefined ? [open] : wide ? lists : current === undefined ? [] : [current];
  const pressed = open?.id ?? (wide ? focused : current?.id);

  // The item in the editor as the board has it now, so one deleted elsewhere meanwhile takes its editor along.
  const editedList = lists.find((list) => list.items.some((item) => item.id === editing));
  const edited = editedList?.items.find((item) => item.id === editing);
  const discussed = lists.flatMap((list) => list.items).find((item) => item.id === discussing);

  // Runs an action that changes lists, or asks for a PIN first where the display isn't allowed to (DSP-4); `manage`
  // does the same for what needs an adult whatever a display's toggles say.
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
  const guardedTo = (path: string) => {
    guarded(() => {
      navigate(path);
    });
  };

  const chooseList = (list: ListView) => {
    if (open?.id === list.id) {
      navigate(screenPath(surface, "lists"));
    } else if (wide && open === undefined && focused !== list.id) {
      setFocused(list.id);
      const motion = window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth";
      document
        .getElementById(columnId(list.id))
        ?.scrollIntoView({ behavior: motion, block: "nearest", inline: "start" });
    } else {
      navigate(screenPath(surface, "lists", list.id));
    }
  };

  const clearChecked = (list: ListView, items: readonly ListItemView[]) => {
    write(async () => {
      // The ids on screen, so an item someone checks while this runs stays.
      await writes.clearChecked(
        list.id,
        items.map((item) => item.id),
      );
      toast(t("cleared", { count: items.length }), {
        action: {
          label: t("undo"),
          onClick: () => {
            writes.restoreItems(list.id, [...items]).catch(() => undefined);
          },
        },
      });
    });
  };

  // The store a grocery list is shown for on this device (LST-9); a store since deleted shows it for none.
  const shownFor = (list: ListView) =>
    list.type === "grocery"
      ? (stores.data?.find((entry) => entry.id === storeChoices.get(list.id)) ?? null)
      : null;
  const deleteItem = (item: ListItemView) => {
    write(async () => {
      await writes.deleteItem(item);
      // Undo queues a restore, which puts the item back where it was (LST-3).
      toast(t("item.deleted", { text: itemName(item) }), {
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

  // What the strip offers while someone types (LST-4, LST-10): checked items to put back, then, on a grocery list, the
  // household's products that match, which aren't on it yet.
  const typed = typing === null ? undefined : lists.find((list) => list.id === typing.listId);
  const offers =
    typed === undefined || typing === null
      ? []
      : [
          ...suggest(typed.items, typing.text).map((item) => ({
            id: item.id,
            text: itemName(item),
            kind: "back" as const,
          })),
          ...(typed.type === "grocery"
            ? suggestProducts(products.data ?? [], typed.items, typing.text)
            : []
          ).map((product) => ({ id: product.id, text: product.name, kind: "product" as const })),
        ];
  const pickLabel = (text: string, kind: SuggestionKind) =>
    kind === "back" ? t("suggest.pick", { text }) : t("suggest.add", { text });
  // The list whose field the app's strip shows under, as its listbox, while it offers anything.
  const stripFor =
    surface === "app" && typing?.focused === true && offers.length > 0 ? typing.listId : null;
  const offerKeys = offers.map(suggestionKey);
  const chosenKey = chosen !== null && offerKeys.includes(chosen) ? chosen : null;
  const pick = (id: string, kind: SuggestionKind) => {
    setChosen(null);
    if (typed === undefined || typing === null) return;
    if (kind === "back") {
      const item = typed.items.find((entry) => entry.id === id);
      if (item === undefined) return;
      // A bought thing back on the list: an uncheck, not a second item of the same name, for its product's store.
      write(() => writes.updateItem(item, putBackPatch(item, products.data ?? [])));
    } else {
      const product = products.data?.find((entry) => entry.id === id);
      if (product === undefined) return;
      // The product's name with any amount typed before it: "2 l mil" adds 2 litres of Whole milk.
      const line = parseQuickAdd(typing.text, true);
      write(() =>
        writes.addItem(typed.id, {
          text: product.name,
          quantity: line?.quantity ?? null,
          unit: line?.unit ?? null,
          note: line?.note ?? null,
        }),
      );
      reportEvent(listItemEvent("suggestion", typed.type));
    }
    setTyping({ listId: typed.id, text: "", focused: true });
  };

  // Where the focus goes as the editor or the aisle dialog closes: an edit or a move can take the item to another
  // category, and the menu that opened the dialog with it, so to the menu in its row as it is now, else to its list's
  // heading (#1394).
  const menuOf = (item: ListItemView): HTMLElement | null => {
    const column = document.getElementById(columnId(item.listId));
    if (column === null) return null;
    return (
      rowControl(column, item.id, LAST_CONTROL) ?? document.getElementById(headingId(item.listId))
    );
  };

  // Moves an item to a place in its run (its aisle on a grocery list), from a drag or the menu (LST-3).
  const moveItem = (item: ListItemView, run: readonly string[], index: number) => {
    const intent = moveTo(run, item.id, index);
    if (intent !== null) write(() => writes.moveItem(item, intent));
  };

  const itemMenu = (list: ListView, item: ListItemView, run: readonly string[] | null) => (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("item.menu", { text: itemName(item) })}
            className="text-text-muted"
          />
        }
      >
        <EllipsisVerticalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              guarded(() => {
                setEditing(item.id);
              });
            }}
          >
            <PencilIcon />
            {t("item.edit")}
          </DropdownMenuItem>
          {(surface === "app" || (item.comments ?? []).length > 0) && (
            // A display only shows them: a comment has an author, and nobody is signed in there (LST-13).
            <DropdownMenuItem
              onClick={() => {
                setDiscussing(item.id);
              }}
            >
              <MessageCircleIcon />
              {t((item.comments ?? []).length === 0 ? "comments.add" : "comments.open")}
            </DropdownMenuItem>
          )}
          {run !== null && (
            // The visible alternative to dragging (SPEC Section 8.2), as the rule editor's order buttons are.
            <>
              <DropdownMenuItem
                disabled={run.indexOf(item.id) === 0}
                onClick={() => {
                  moveItem(item, run, 0);
                }}
              >
                <ArrowUpToLineIcon />
                {t("item.moveTop")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={run.indexOf(item.id) === 0}
                onClick={() => {
                  moveItem(item, run, run.indexOf(item.id) - 1);
                }}
              >
                <ArrowUpIcon />
                {t("item.moveUp")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={run.indexOf(item.id) === run.length - 1}
                onClick={() => {
                  moveItem(item, run, run.indexOf(item.id) + 1);
                }}
              >
                <ArrowDownIcon />
                {t("item.moveDown")}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <UserRoundIcon />
              {t("item.assign")}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={itemAssignees(item)[0] ?? ""}
                onValueChange={(value: string) => {
                  // One person at most on Lists' items (LST-2); several are a to-do's, on To-dos.
                  write(() =>
                    writes.updateItem(item, { assigneeIds: value === "" ? [] : [value] }),
                  );
                }}
              >
                <DropdownMenuRadioItem value="" closeOnClick>
                  {t("item.nobody")}
                </DropdownMenuRadioItem>
                {choosable.map((member) => (
                  <DropdownMenuRadioItem key={member.id} value={member.id} closeOnClick>
                    {member.name}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {list.type === "grocery" && mayManage && (
            <DropdownMenuItem
              onClick={() => {
                manage(() => {
                  movedRef.current = item;
                  setMoving(item);
                });
              }}
            >
              <ArrowRightLeftIcon />
              {t("item.move")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            variant="destructive"
            onClick={() => {
              deleteItem(item);
            }}
          >
            <Trash2Icon />
            {t("item.delete")}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  /**
   * An item's row.
   *
   * @param list - Its list.
   * @param item - The item.
   * @param run - The unchecked items it moves among (its aisle on a grocery list), or null for a checked item.
   * @returns The row.
   */
  const row = (list: ListView, item: ListItemView, run: readonly string[] | null = null) => {
    // The one store it's for, unless the list is shown for that store (LST-9).
    const store =
      item.storeId == null || item.storeId === shownFor(list)?.id
        ? undefined
        : stores.data?.find((entry) => entry.id === item.storeId)?.name;
    return (
      <ListItemRow
        key={item.id}
        text={itemName(item)}
        store={store}
        // A grocery item's note ("large", LST-10) under its name.
        note={list.type === "grocery" ? item.note : undefined}
        checked={item.checked}
        color={list.color}
        amount={formatQuantity(item.quantity, null, item.unit)}
        from={fromRecipes(item.recipeIds)}
        assignees={rowPeople(itemAssignees(item), members.data)}
        pending={item.pending === true}
        disabled={!canWrite}
        onCheckedChange={(checked) => {
          write(() => writes.updateItem(item, { checked }));
        }}
        comments={
          item.comments === undefined || item.comments.length === 0
            ? undefined
            : {
                count: item.comments.length,
                label: t("comments.count", {
                  text: itemName(item),
                  count: item.comments.length,
                }),
                onOpen: () => {
                  setDiscussing(item.id);
                },
              }
        }
        menu={canWrite ? itemMenu(list, item, run) : undefined}
        handle={
          canWrite && run !== null ? (
            <button
              type="button"
              aria-label={t("item.drag", { text: itemName(item) })}
              // Out of the tab order: the menu's Move buttons are the keyboard's way to reorder.
              tabIndex={-1}
              className="-mr-1.5 flex h-9 w-5 shrink-0 cursor-grab touch-none items-center justify-center text-text-muted active:cursor-grabbing"
              {...handle(item.id, run, (id, order, index) => {
                if (id === item.id) moveItem(item, order, index);
              })}
            >
              <GripVerticalIcon className="size-4" />
            </button>
          ) : undefined
        }
      />
    );
  };

  const listMenu = (list: ListView) => (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={t("menu", { name: list.name })} />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-40">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              guardedTo(screenPath(surface, "lists", list.id, "edit"));
            }}
          >
            <PencilIcon />
            {t("edit")}
          </DropdownMenuItem>
          {/* Sharing hands the list to another app or a file, which a wall display has no use for (DSP-5). */}
          {surface === "app" && (
            <DropdownMenuItem
              onClick={() => {
                shareList(list, listText(list), () => {
                  setSharing(list);
                });
              }}
            >
              <Share2Icon />
              {t("share")}
            </DropdownMenuItem>
          )}
          {mayManage && !list.isDefaultGrocery && (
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
              {t("delete")}
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const runRows = (list: ListView, items: readonly ListItemView[]): ReactNode[] => {
    const run = items.map((item) => item.id);
    const dragging = drag !== null && run.includes(drag.id) ? drag : null;
    // No line where the row already is: dropping there changes nothing.
    const target =
      dragging === null || moveTo(run, dragging.id, dragging.target) === null
        ? -1
        : dragging.target;
    const line = <div key="drop" aria-hidden className="mx-2 h-0.5 rounded-full bg-primary" />;
    const rows: ReactNode[] = [];
    let place = 0;
    for (const item of items) {
      const lifted = dragging?.id === item.id;
      if (!lifted && place === target) rows.push(line);
      rows.push(
        <div
          key={item.id}
          data-item-id={item.id}
          // A row the column's focus hand-off knows by the item's id, wherever it shows (ListColumn).
          {...focusRowProps(item.id)}
          className={cn(lifted && "relative z-10 rounded-lg bg-surface shadow-md")}
          style={lifted ? { transform: `translateY(${String(dragging.dy)}px)` } : undefined}
        >
          {row(list, item, run)}
        </div>,
      );
      if (!lifted) place += 1;
    }
    if (place === target) rows.push(line);
    return rows;
  };

  const column = (list: ListView) => {
    const store = shownFor(list);
    const layout = layoutList(list.type, list.items, store);
    return (
      <ListColumn
        key={list.id}
        id={columnId(list.id)}
        name={list.name}
        icon={list.icon}
        color={list.color}
        count={list.uncheckedCount}
        countLabel={t("count", { count: list.uncheckedCount })}
        pending={list.pending === true}
        menu={canWrite ? listMenu(list) : undefined}
      >
        {syncs.data
          ?.filter((sync) => sync.listId === list.id)
          .map((sync) => (
            <p key={sync.id} className="px-2.5 pt-2 text-caption text-text-muted">
              {t("mirrored", {
                remote: sync.remoteListName,
                service: syncWords(`services.${sync.service}`),
              })}
            </p>
          ))}
        {/* Which store it's shown for: anyone may choose, as it changes only this device's view. */}
        {list.type === "grocery" && stores.data !== undefined && stores.data.length > 0 && (
          <div className="px-2.5 pt-2.5">
            <SelectField
              label={t("showFor", { name: list.name })}
              hideLabel
              value={store?.id ?? ""}
              onValueChange={(value) => {
                chooseStore(list.id, value === "" ? null : value);
              }}
              options={[
                { value: "", label: t("allStores") },
                ...stores.data.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
            />
          </div>
        )}
        {canWrite && (
          <QuickAddRow
            className="p-2.5 pb-1.5"
            inputId={inputId(list.id)}
            label={t("addTo", { name: list.name })}
            placeholder={t("addPlaceholder")}
            addLabel={t("add")}
            voice={{ label: t("voice"), listeningLabel: t("listening") }}
            onAdd={(line, via) => {
              const item = parseQuickAdd(line, list.type === "grocery");
              if (item !== null) {
                write(() => writes.addItem(list.id, item));
                reportEvent(listItemEvent(via === "voice" ? "voice" : "quick-add", list.type));
              }
            }}
            value={typing?.listId === list.id ? typing.text : ""}
            onValueChange={(text) => {
              setTyping({ listId: list.id, text, focused: true });
              setChosen(null);
            }}
            onFocusChange={(hasFocus) => {
              setChosen(null);
              setTyping((before) =>
                hasFocus
                  ? {
                      listId: list.id,
                      text: before?.listId === list.id ? before.text : "",
                      focused: hasFocus,
                    }
                  : before === null
                    ? null
                    : { ...before, focused: hasFocus },
              );
            }}
            // In the app, the field is the combobox of the strip under it (WCAG 2.1.1, #1394); a display's strip sits
            // on its own keyboard, pressed by touch.
            combobox={
              surface === "app"
                ? {
                    expanded: stripFor === list.id,
                    listboxId: listboxId(list.id),
                    activeOptionId:
                      stripFor === list.id && chosenKey !== null
                        ? optionId(listboxId(list.id), chosenKey)
                        : null,
                    onKeyDown: (event) => {
                      // A key while an input method composes, or with a modifier, is the field's own.
                      if (
                        event.nativeEvent.isComposing ||
                        event.altKey ||
                        event.ctrlKey ||
                        event.metaKey
                      ) {
                        return;
                      }
                      const step = stepChoice(
                        stripFor === list.id ? offerKeys : [],
                        chosen,
                        event.key,
                      );
                      if (!step.handled) return;
                      event.preventDefault();
                      setChosen(step.active);
                      const picked = offers.find((offer) => suggestionKey(offer) === step.pick);
                      if (picked !== undefined) pick(picked.id, picked.kind);
                    },
                  }
                : undefined
            }
          />
        )}
        {surface === "app" && typing?.listId === list.id && typing.focused && (
          <SuggestionStrip
            label={t("suggest.label")}
            suggestions={offers}
            pickLabel={pickLabel}
            onPick={pick}
            listbox={{ id: listboxId(list.id), active: chosenKey }}
            className="border-t-0 bg-transparent px-2.5 pt-0 pb-1.5"
          />
        )}
        <div className="flex flex-col px-1.5 pb-1.5">
          {layout.groups.length === 0 && layout.checked.length === 0 && (
            <p className="px-2 py-3 text-sm text-text-muted">
              {store === null ? t("empty") : t("emptyAtStore", { store: store.name })}
            </p>
          )}
          {layout.groups.map((group) => (
            <div
              key={group.aisle ?? "items"}
              // An aisle is a group named by its heading, so it's clear which aisle an item is under.
              role={group.aisle === null ? undefined : "group"}
              aria-labelledby={
                group.aisle === null ? undefined : `${columnId(list.id)}-${group.aisle}`
              }
              className="flex flex-col"
            >
              {group.aisle !== null && (
                <h3
                  id={`${columnId(list.id)}-${group.aisle}`}
                  className="mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase"
                >
                  {group.label === null
                    ? aisles(group.aisle)
                    : t.rich("aisleAt", {
                        aisle: aisles(group.aisle),
                        label: group.label,
                        // Where the aisle is in the store the list is shown for ("Aisle 12", LST-9), in plain type.
                        at: (chunks) => (
                          <span className="font-bold tracking-normal normal-case">{chunks}</span>
                        ),
                      })}
                </h3>
              )}
              {runRows(list, group.items)}
            </div>
          ))}
          {layout.checked.length > 0 && (
            <CheckedSection
              title={t("checked", { count: layout.checked.length })}
              clearLabel={t("clear")}
              focusAfterClear={() => document.getElementById(headingId(list.id))}
              onClear={
                canWrite
                  ? () => {
                      clearChecked(list, layout.checked);
                    }
                  : undefined
              }
            >
              {layout.checked.map((item) => (
                <div key={item.id} {...focusRowProps(item.id)}>
                  {row(list, item)}
                </div>
              ))}
            </CheckedSection>
          )}
        </div>
      </ListColumn>
    );
  };

  const back = open !== undefined && (
    <IconButton
      label={t("allLists")}
      onClick={() => {
        navigate(screenPath(surface, "lists"));
      }}
    >
      <ArrowLeftIcon />
    </IconButton>
  );
  const newList = (className: string | undefined) =>
    canWrite && (
      <Button
        className={className}
        onClick={() => {
          guardedTo(screenPath(surface, "lists", "new"));
        }}
      >
        <PlusIcon data-icon="inline-start" />
        {t("newList")}
      </Button>
    );

  return (
    <div className="flex flex-col gap-3 pb-20 md:pb-0">
      {/* The app's title row; on a display the rail names the tab, as the calendar's does, so its controls join the
          chips' row instead. */}
      {surface === "app" && (
        <div className="flex items-center gap-2">
          {back}
          <h1 className="text-title">{t("title")}</h1>
          {/* The Products page is the app's alone (it has no display route), and an adult's. */}
          {canManage && (
            <Button
              variant="outline"
              className="ml-auto"
              onClick={() => {
                navigate(screenPath(surface, "lists", "products"));
              }}
            >
              <PackageIcon data-icon="inline-start" />
              {t("productsLink")}
            </Button>
          )}
          {newList(canManage ? undefined : "ml-auto")}
        </div>
      )}
      <div className="flex items-center gap-2">
        {surface === "display" && back}
        <div
          role="group"
          aria-label={t("chips")}
          className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1"
        >
          {lists.map((list) => (
            <Chip
              key={list.id}
              pressed={pressed === list.id}
              onPressedChange={() => {
                chooseList(list);
              }}
              className="pl-3"
              leading={<span aria-hidden>{list.icon}</span>}
            >
              {list.name}
              <CountPill color={list.color} count={list.uncheckedCount} />
            </Chip>
          ))}
        </div>
        {surface === "display" && newList(undefined)}
      </div>
      {open !== undefined || !wide ? (
        <div className="flex flex-col">{shown.map(column)}</div>
      ) : (
        // The display's columns are narrower in rem, which it scales up: 11rem is the phone's 17 at its size.
        <BoardColumns className={surface === "display" ? "*:basis-44" : undefined}>
          {shown.map(column)}
        </BoardColumns>
      )}
      {/* The display's corner button for the list's field. The app has none: on a phone the list's own field and +
          sit under its name, so a corner button was one add button too many (#1653). */}
      {surface === "display" && canWrite && current !== undefined && (
        <FloatingActionButton
          label={t("addItem")}
          // Above the display's bottom tab bar when it stands in portrait.
          className="portrait:bottom-18"
          onClick={() => {
            document.getElementById(inputId(current.id))?.focus();
          }}
        >
          <PlusIcon />
        </FloatingActionButton>
      )}
      <DialogPresence>
        {canEdit && (creating || (open !== undefined && view[1] === "edit")) && (
          <ListEditor
            // A fresh form for each list.
            key={open?.id ?? "new"}
            list={open}
            lists={board ?? []}
            // To-do lists are made in To-dos (LST-8); Lists makes Other lists unless asked for Grocery.
            types={["grocery", "generic"]}
            defaultType="generic"
            onClose={(createdId) => {
              // Back to where the editor was opened from, or on to the list just made; replacing the dialog's own
              // entry, so Back doesn't open it again.
              const id = createdId ?? open?.id;
              navigate(
                id === undefined ? screenPath(surface, "lists") : screenPath(surface, "lists", id),
                { replace: true },
              );
            }}
          />
        )}
      </DialogPresence>
      {surface === "display" && typing?.focused === true && (
        // Fixed, so outside anything that moves the screen (FixedLayer, in place on a display, #1789).
        <FixedLayer>
          <SuggestionStrip
            label={t("suggest.label")}
            suggestions={offers}
            pickLabel={pickLabel}
            onPick={pick}
            // Docked on the keyboard's top edge (display/keyboard.tsx sets the inset), above dialogs' overlays too.
            className="fixed inset-x-0 z-[60] bottom-[var(--keyboard-inset,0px)]"
          />
        </FixedLayer>
      )}
      {surface === "app" && (
        // How many suggestions the strip under the field offers, said by a screen reader as the count changes.
        <p role="status" className="sr-only">
          {stripFor === null ? "" : t("suggest.count", { count: offers.length })}
        </p>
      )}
      <ShareDialog
        list={sharing}
        text={sharing === null ? "" : listText(sharing)}
        markdown={sharing === null ? "" : listText(sharing, "markdown")}
        onClose={() => {
          setSharing(null);
        }}
      />
      <DialogPresence>
        {edited !== undefined && (
          <ItemEditor
            // A fresh form for each item.
            key={edited.id}
            item={edited}
            members={choosable}
            note={editedList?.type === "grocery"}
            stores={editedList?.type === "grocery" ? stores.data : undefined}
            // Always buy here gives the product its store, as moving an item to another category files its product.
            canManage={canManage}
            requestPin={requestPin}
            onSave={(patch) => {
              write(() => writes.updateItem(edited, patch));
            }}
            focusAfter={() => menuOf(edited)}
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
            focusAfter={() => menuOf(discussed)}
            onClose={() => {
              setDiscussing(null);
            }}
          />
        )}
      </DialogPresence>
      <AisleDialog
        item={moving}
        onClose={() => {
          setMoving(null);
        }}
        finalFocus={() => (movedRef.current === null ? null : menuOf(movedRef.current)) ?? true}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next) setDeleting(null);
        }}
        title={t("deleteTitle", { name: deleting?.name ?? "" })}
        description={t("deleteDescription")}
        confirmLabel={t("delete")}
        onConfirm={async () => {
          if (deleting === null) return;
          await deleteList.mutateAsync({ id: deleting.id });
          if (open?.id === deleting.id) navigate(screenPath(surface, "lists"), { replace: true });
        }}
      />
    </div>
  );
}
