// to-grocery-dialog.tsx: adding meals to a grocery list: which list, each recipe line ticked or not (pantry staples start
// unticked), what each would do to the list, and Add.
"use client";

import { itemName, type ToGrocery, type ToGroceryResult } from "@app/shared";
import { CheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { LoadingRows } from "@/components/loading-skeletons";
import { Amount } from "@/components/amount";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { useListBoardView } from "@/lib/offline-lists";
import { useHousehold, useProducts } from "@/lib/queries";
import { useFormatQuantity } from "@/lib/use-format-quantity";
import { cn } from "@/lib/utils";
import { reportEvent } from "@/lib/reports";
import { listItemEvent } from "@/lib/report-events";
import { useAddToGrocery } from "./plan-writes";
import {
  chooseOf,
  excludeOf,
  initiallyTicked,
  previewLines,
  previewMerge,
  type LineFate,
  type Portion,
  type PreviewLine,
} from "./to-grocery";

export interface GroceryPreviewListProps {
  readonly lines: readonly PreviewLine[];
  /** The keys of the lines to add. */
  readonly ticked: ReadonlySet<string>;
  readonly onTickedChange: (key: string, ticked: boolean) => void;
  /** What each ticked line does (`previewMerge`). */
  readonly fates: ReadonlyMap<string, LineFate>;
  /** The part chosen of each line naming a choice of products (LST-12), by its key; the first when absent. */
  readonly chosen?: ReadonlyMap<string, number>;
  readonly onChosenChange?: (key: string, part: number) => void;
  /** The products' names by id, for a choice's options. */
  readonly names?: ReadonlyMap<string, string>;
}

/**
 * The lines as checkboxes named by their text, each noting its recipe and what it does to the list; a line naming a
 * choice of products ("butter or margarine") also offers which one to add.
 */
export function GroceryPreviewList({
  lines,
  ticked,
  onTickedChange,
  fates,
  chosen = new Map(),
  onChosenChange,
  names = new Map(),
}: GroceryPreviewListProps) {
  const t = useTranslations("app.meals.toGrocery");
  const formatQuantity = useFormatQuantity();
  if (lines.length === 0) return <p className="text-body text-text-muted">{t("nothing")}</p>;
  return (
    <ul aria-label={t("lines")} className="flex flex-col divide-y divide-border">
      {lines.map((line) => {
        const on = ticked.has(line.key);
        const amount = formatQuantity(line.qty, null, line.unit);
        // The checkbox's name reads the two together; the row shows the amount as its own piece.
        const text = [amount, line.name].filter((part) => part !== "").join(" ");
        const fate = fates.get(line.key);
        const note = !on
          ? line.staple
            ? t("staple")
            : t("skipped")
          : fate?.kind === "adds"
            ? t("adds", { item: fate.to })
            : fate?.kind === "combined"
              ? t("combined")
              : t("new");
        return (
          <li key={line.key} className="flex items-center gap-2 py-1.5">
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              aria-label={text}
              data-slot="touch"
              onClick={() => {
                onTickedChange(line.key, !on);
              }}
              className="flex size-9 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-5 items-center justify-center rounded-md border-2 border-primary",
                  on && "bg-primary text-primary-foreground",
                )}
              >
                {on && <CheckIcon className="size-3.5" strokeWidth={3.5} />}
              </span>
            </button>
            <div className="flex min-w-0 flex-1 flex-col">
              <span
                className={cn(
                  "flex min-w-0 items-center gap-2 text-body font-semibold",
                  !on && "text-text-muted",
                )}
              >
                <span className="min-w-0">{line.name}</span>
                <Amount
                  text={amount}
                  variant="pill"
                  className={on ? undefined : "text-text-muted"}
                />
              </span>
              <span className="text-caption text-text-muted">
                {t("from", { recipe: line.recipeTitle })} · {note}
              </span>
              {line.either && line.productIds.length > 1 && onChosenChange !== undefined && (
                <SelectField
                  label={t("choice", { line: line.name })}
                  hideLabel
                  className="mt-1"
                  disabled={!on}
                  value={String(chosen.get(line.key) ?? 0)}
                  onValueChange={(part) => {
                    onChosenChange(line.key, Number(part));
                  }}
                  options={line.productIds.map((id, part) => ({
                    value: String(part),
                    label: names.get(id) ?? line.name,
                  }))}
                />
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export interface ToGroceryDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Names what's being added, such as "Add this week to groceries". */
  readonly title: string;
  /** What the server reads: a recipe at a number of servings, a day, or a week. */
  readonly source: ToGrocery["source"];
  /** The portions the preview reads; undefined while their recipes load. */
  readonly portions: readonly Portion[] | undefined;
  /** Called once the meals are added, with where they went. */
  readonly onAdded?: (result: ToGroceryResult) => void;
  /** Opens the list the meals went to, from the toast's Open list; no action without it. */
  readonly onOpenList?: (listId: string) => void;
}

/**
 * The dialog: the household's grocery lists (the default first), the preview, and Add. The opener gives it a new key
 * each time it opens, so the ticks start again from the staples rule.
 *
 * Side effects: Add posts the source and the unticked lines (POST /meal-plan/to-grocery), toasts what it did (with
 * Open list when given), and closes.
 */
export function ToGroceryDialog({
  open,
  onOpenChange,
  title,
  source,
  portions,
  onAdded,
  onOpenList,
}: ToGroceryDialogProps) {
  const t = useTranslations("app.meals.toGrocery");
  const household = useHousehold();
  const board = useListBoardView();
  const add = useAddToGrocery();
  const [listId, setListId] = useState<string | null>(null);
  // The lines untouched follow the staples rule; these are the ones someone ticked or unticked.
  const [changes, setChanges] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  // The product picked of each choice line; the first when it isn't here.
  const [chosen, setChosen] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [failed, setFailed] = useState(false);
  const lists = (board.lists ?? [])
    .filter((list) => list.type === "grocery")
    .sort((a, b) => Number(b.isDefaultGrocery) - Number(a.isDefaultGrocery));
  const list = lists.find((candidate) => candidate.id === listId) ?? lists[0];
  const products = useProducts();
  const names = useMemo(
    () => new Map((products.data ?? []).map((product) => [product.id, product.name] as const)),
    [products.data],
  );
  const lines = useMemo(
    () =>
      portions === undefined
        ? undefined
        : previewLines(
            portions,
            new Map(
              (products.data ?? []).flatMap((product) =>
                product.keys.map((key) => [key, product.id] as const),
              ),
            ),
          ),
    [portions, products.data],
  );
  const ticked = useMemo(() => {
    const keys = lines === undefined ? new Set<string>() : initiallyTicked(lines);
    for (const [key, on] of changes) {
      if (on) keys.add(key);
      else keys.delete(key);
    }
    return keys;
  }, [lines, changes]);
  const preview =
    lines === undefined
      ? undefined
      : previewMerge(
          lines,
          ticked,
          (list?.items ?? [])
            .filter((item) => !item.checked)
            .map((item) => ({
              id: item.id,
              text: item.text,
              productId: item.product?.id ?? null,
              // Named as the board names it, its product's (LST-10).
              name: itemName(item),
              quantity: item.quantity,
              unit: item.unit,
            })),
          household.data?.units ?? "metric",
          { chosen, names },
        );

  const submit = async () => {
    if (lines === undefined || list === undefined) return;
    setFailed(false);
    try {
      const result = await add.mutateAsync({
        listId: list.id,
        source,
        exclude: excludeOf(lines, ticked),
        choose: chooseOf(lines, chosen),
      });
      reportEvent(listItemEvent("meals", "grocery"));
      toast(
        t("done", { added: result.added, merged: result.merged }),
        onOpenList === undefined
          ? undefined
          : {
              action: {
                label: t("openList"),
                onClick: () => {
                  onOpenList(result.listId);
                },
              },
            },
      );
      onAdded?.(result);
      onOpenChange(false);
    } catch {
      setFailed(true);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t("description")}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-3">
        {lists.length > 1 && list !== undefined && (
          <SelectField
            label={t("list")}
            value={list.id}
            onValueChange={setListId}
            options={lists.map((candidate) => ({ value: candidate.id, label: candidate.name }))}
          />
        )}
        {lines === undefined || preview === undefined ? (
          <LoadingRows label={t("loading")} rows={5} circle />
        ) : (
          <GroceryPreviewList
            lines={lines}
            ticked={ticked}
            onTickedChange={(key, on) => {
              setChanges((current) => new Map(current).set(key, on));
            }}
            fates={preview.fates}
            chosen={chosen}
            onChosenChange={(key, part) => {
              setChosen((current) => new Map(current).set(key, part));
            }}
            names={names}
          />
        )}
        {preview !== undefined && ticked.size > 0 && (
          <p className="text-body text-text-muted">
            {t("summary", { added: preview.added, merged: preview.merged })}
          </p>
        )}
        {failed && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("failed")}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button
          variant="outline"
          className="flex-1 sm:flex-none"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t("cancel")}
        </Button>
        <Button
          className="flex-1 sm:flex-none"
          pending={add.isPending}
          disabled={ticked.size === 0 || list === undefined}
          onClick={() => {
            void submit();
          }}
        >
          {t("add")}
        </Button>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}
