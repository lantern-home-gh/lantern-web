// grocery-card.tsx: Home's grocery card: how many things the household's Grocery list still has to buy, and the next
// of them, a line of names while it's small and checkable rows by category once it's large, with waiting writes in.
"use client";

import { itemAssignees, itemName } from "@app/shared";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";
import { DashboardCard } from "@/components/dashboard";
import { LoadingLines } from "@/components/loading-skeletons";
import { useCardColumns, useCardRows } from "@/components/dashboard-grid";
import { ListItemRow } from "@/components/lists/list-item-row";
import { rowPeople } from "@/components/lists/row-people";
import { MovingRow } from "@/components/moving-row";
import { screenPath, type Surface } from "@/lib/navigation";
import { useListBoardView, type ListItemView } from "@/lib/offline-lists";
import { useListWrites } from "@/lib/offline-writes-lists";
import { useMembers, useStores } from "@/lib/queries";
import { useFormatQuantity } from "@/lib/use-format-quantity";
import { useLeaving } from "@/lib/use-leaving";
import { layoutList } from "../lists/group";
import { useStoreChoices } from "../lists/store-choice";
import {
  fitGroups,
  groceryHeadings,
  groceryRowsEstimate,
  groceryShown,
  groceryView,
  type ItemGroup,
} from "./capacity";
import { cardPath } from "./cards";
import { useBoxRoom } from "./use-box-room";

/** A category's heading over its rows, as Lists draws one. */
const HEADING = "mx-2 mt-2.5 mb-1 text-xs font-extrabold tracking-wider text-text-muted uppercase";

/** The "+N more" line under the rows. */
const MORE = "px-2 pt-1 text-body font-semibold text-text-muted";

/**
 * A heading's, a row's, and the "+N more" line's heights, from the probe, each part in a box of its own that holds its
 * margins (`flow-root`).
 *
 * @param probe - The probe: a heading, a row, and the line, each marked with `data-probe`.
 * @returns Their heights.
 */
function grocerySizes(probe: HTMLElement): {
  readonly heading: number;
  readonly row: number;
  readonly more: number;
} {
  const height = (part: string) =>
    probe.querySelector(`[data-probe="${part}"]`)?.getBoundingClientRect().height ?? 0;
  return { heading: height("heading"), row: height("row"), more: height("more") };
}

/**
 * The grocery card (DASH-1): the unchecked count in the list's colour, and the next items in the list's order, or
 * that there's nothing to buy. Its title opens the list itself.
 *
 * Small, it names the next items in a line (`groceryShown`). From `GROCERY_ROWS_FROM` up (#1815) it lists them as
 * Lists' own rows, with each one's amount, note, store, and person, checkable by Lists' rules (`useListWrites`, a
 * display's own toggle or a PIN), a checked row leaving as the to-dos card's do; tall enough, under their categories'
 * headings, in the order of the store this device shows the list for (`layoutList`). As many rows as fit the box show
 * (`fitGroups` over what `useBoxRoom` measures on Home's grid, or an estimate stacked), then "+N more".
 *
 * @param props - The surface and the right to check.
 * @param props.surface - The app or a display.
 * @param props.canEdit - Whether a check is written at once: list writes, which a display has through its own toggle
 *   (`editLists`), and the app always.
 * @param props.requestPin - On a display without that toggle, asks for a PIN before the check.
 */
export function GroceryCard({
  surface,
  canEdit = true,
  requestPin,
}: {
  readonly surface: Surface;
  readonly canEdit?: boolean;
  readonly requestPin?: (then: () => void) => void;
}) {
  const t = useTranslations("app.home.grocery");
  const home = useTranslations("app.home");
  const cards = useTranslations("app.home.cards");
  const lists = useTranslations("app.lists");
  const aisles = useTranslations("lists.aisles");
  const { lists: board, isPending: boardPending } = useListBoardView();
  const grocery = board?.find((list) => list.isDefaultGrocery);
  const unchecked = grocery?.items.filter((item) => !item.checked) ?? [];
  const rows = useCardRows("grocery");
  const view = groceryView(useCardColumns("grocery"), rows);
  // As many of the next items, over as many lines, as the card's box holds (#1814).
  const fits = groceryShown(rows);
  const names = unchecked.slice(0, fits.items).map((item) => itemName(item));

  // The rows view (#1815): the list as Lists lays it out for the store this device shows it for.
  const stores = useStores();
  const storeChoices = useStoreChoices();
  const members = useMembers();
  const writes = useListWrites();
  const formatQuantity = useFormatQuantity();
  const { fitRef, probeRef, measured } = useBoxRoom(grocerySizes);
  const shownFor =
    grocery === undefined
      ? null
      : (stores.data?.find((store) => store.id === storeChoices.get(grocery.id)) ?? null);
  const layout = grocery === undefined ? null : layoutList("grocery", grocery.items, shownFor);
  const headings = groceryHeadings(rows);
  const groups: ItemGroup<ListItemView>[] =
    layout === null
      ? []
      : headings
        ? layout.groups.map((group) => ({ key: group.aisle ?? "items", items: group.items }))
        : [{ key: "items", items: layout.groups.flatMap((group) => group.items) }];
  const fitted = fitGroups(
    view === "rows" ? groups : [],
    measured === null
      ? { room: groceryRowsEstimate(rows), row: 1, heading: 0, more: 0 }
      : { room: measured.room, ...measured.probe },
    headings && measured !== null,
  );
  // A row checked here stays for its exit, shown as it is now, before the rows below close up (#693).
  const shown = useLeaving(
    fitted.groups.flatMap((group) => group.items.map((item) => ({ item, group: group.key }))),
    (row) => row.item.id,
  );
  // Back into their groups, in order, leaving rows with theirs.
  const shownGroups: { key: string; rows: (typeof shown)[number][] }[] = [];
  for (const row of shown) {
    const last = shownGroups.at(-1);
    if (last?.key === row.item.group) last.rows.push(row);
    else shownGroups.push({ key: row.item.group, rows: [row] });
  }
  const label = (key: string) => {
    const group = layout?.groups.find((each) => (each.aisle ?? "items") === key);
    if (group?.aisle == null) return null;
    return group.label === null
      ? aisles(group.aisle)
      : lists.rich("aisleAt", {
          aisle: aisles(group.aisle),
          label: group.label,
          at: (chunks) => <span className="font-bold tracking-normal normal-case">{chunks}</span>,
        });
  };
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
      title={cards("grocery")}
      href={
        grocery === undefined
          ? cardPath(surface, "grocery")
          : screenPath(surface, "lists", grocery.id)
      }
      aside={
        unchecked.length === 0 ? undefined : (
          <span
            className="rounded-pill bg-(--count-fill) px-2.5 py-0.5 text-caption font-extrabold text-(--count-ink)"
            style={
              {
                "--count-fill": `var(--member-${grocery?.color ?? "lime"}-fill)`,
                "--count-ink": `var(--member-${grocery?.color ?? "lime"}-ink)`,
              } as CSSProperties
            }
          >
            {t("count", { count: unchecked.length })}
          </span>
        )
      }
    >
      {board === undefined && boardPending ? (
        <LoadingLines label={t("loading")} lines={view === "names" ? 2 : 4} />
      ) : unchecked.length === 0 || view === "names" || grocery === undefined ? (
        <p
          className="line-clamp-(--lines) text-body text-text-muted"
          style={{ "--lines": fits.lines } as CSSProperties}
        >
          {unchecked.length === 0
            ? t("empty")
            : `${names.join(" · ")}${unchecked.length > fits.items ? " …" : ""}`}
        </p>
      ) : (
        // The rows' room, measured from here to the box's foot; the hidden probe gives a heading's, a row's, and the
        // "+N more" line's heights as drawn, clipped so it never adds empty scroll.
        <div ref={fitRef} className="relative flex flex-col overflow-hidden">
          <div
            ref={probeRef}
            aria-hidden
            inert
            className="pointer-events-none invisible absolute inset-x-0 top-0"
          >
            <div data-probe="heading" className="flow-root">
              <h3 className={HEADING}>{aisles("other")}</h3>
            </div>
            <div data-probe="row" className="flow-root">
              <ListItemRow
                text={aisles("other")}
                checked={false}
                color={grocery.color}
                onCheckedChange={() => undefined}
              />
            </div>
            <div data-probe="more" className="flow-root">
              <p className={MORE}>{home("more", { count: 1 })}</p>
            </div>
          </div>
          {shownGroups.map((group) => {
            const heading = headings && measured !== null ? label(group.key) : null;
            const headingId = `home-grocery-${group.key}`;
            return (
              <div
                key={group.key}
                role={heading === null ? undefined : "group"}
                aria-labelledby={heading === null ? undefined : headingId}
                className="flex flex-col"
              >
                {heading !== null && (
                  <h3 id={headingId} className={HEADING}>
                    {heading}
                  </h3>
                )}
                <ul className="flex flex-col">
                  {group.rows.map(({ item: { item }, motion }) => (
                    <li key={item.id}>
                      <MovingRow motion={motion}>
                        <ListItemRow
                          burst
                          text={itemName(item)}
                          checked={item.checked}
                          color={grocery.color}
                          amount={formatQuantity(item.quantity, null, item.unit)}
                          note={item.note}
                          // The one store it's for, unless the list is shown for that store (LST-9).
                          store={
                            item.storeId == null || item.storeId === shownFor?.id
                              ? undefined
                              : stores.data?.find((store) => store.id === item.storeId)?.name
                          }
                          assignees={rowPeople(itemAssignees(item), members.data)}
                          pending={item.pending === true}
                          disabled={!canEdit && requestPin === undefined}
                          onCheckedChange={(checked) => {
                            check(() => writes.updateItem(item, { checked }));
                          }}
                        />
                      </MovingRow>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          {fitted.more > 0 && <p className={MORE}>{home("more", { count: fitted.more })}</p>}
        </div>
      )}
    </DashboardCard>
  );
}
