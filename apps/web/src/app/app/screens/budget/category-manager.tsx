// category-manager.tsx: the household's budget categories managed on the Plan page: added, renamed, given an icon,
// moved within their kind, left out of the charts, archived, and brought back.
"use client";

import type { BudgetCategory, BudgetCategoryKind, BudgetIcon } from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { CategoryIcon } from "@/components/budget/category-icon";
import { IconPicker } from "@/components/budget/icon-picker";
import { IconButton } from "@/components/icon-button";
import { SelectField } from "@/components/select-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useBudgetCategories } from "@/lib/queries";
import { useCategoryWrites } from "./budget-writes";

/**
 * Managing the categories (BUD-2): the list is the household's, so any adult changes it, and a change shows in every
 * budget. A category's icon saves as it's picked and its name as it's left; a spending category's Leave out of charts
 * switch saves as it's pressed (#1820); deleting one with transactions archives it, which keeps them, and an archived
 * one can be brought back. Online only.
 */
export function CategoryManager() {
  const t = useTranslations("app.budget.categories");
  const categories = useBudgetCategories(true).data ?? [];
  const writes = useCategoryWrites();
  const [failed, setFailed] = useState(false);
  const onError = () => {
    setFailed(true);
  };
  // The category being moved, and where to: its arrow spins until the list shows it there.
  const moving = writes.update.isPending ? writes.update.variables : null;
  const movingTo = (id: string) => (moving?.id === id ? moving.patch.sortOrder : undefined);
  const live = categories.filter((category) => !category.archived);
  const archived = categories.filter((category) => category.archived);

  return (
    <section aria-labelledby="budget-categories" className="flex flex-col gap-3">
      <h2 id="budget-categories" className="text-body font-extrabold">
        {t("title")}
      </h2>
      <p className="text-caption text-text-muted">{t("hint")}</p>
      {(["income", "expense"] as const).map((kind) => {
        const ofKind = live.filter((category) => category.kind === kind);
        return (
          <ul key={kind} aria-label={t(kind)} className="flex flex-col gap-2">
            {ofKind.map((category, index) => (
              // Keyed by what's shown too, so a change from elsewhere replaces the fields' text.
              <li
                key={`${category.id}:${category.name}`}
                className="flex flex-wrap items-center gap-2"
              >
                <IconPicker
                  value={category.icon}
                  label={t("iconOf", { name: category.name })}
                  onChange={(icon) => {
                    if (icon === category.icon) return;
                    writes.update.mutate({ id: category.id, patch: { icon } }, { onError });
                  }}
                />
                <Input
                  aria-label={t("nameOf", { name: category.name })}
                  defaultValue={category.name}
                  className="h-8 min-w-40 flex-1"
                  onBlur={(event) => {
                    const name = event.target.value.trim();
                    if (name === "" || name === category.name) return;
                    writes.update.mutate({ id: category.id, patch: { name } }, { onError });
                  }}
                />
                <IconButton
                  label={t("up", { name: category.name })}
                  variant="ghost"
                  size="sm"
                  focusableWhenDisabled
                  disabled={index === 0}
                  pending={movingTo(category.id) === index - 1}
                  onClick={() => {
                    writes.update.mutate(
                      { id: category.id, patch: { sortOrder: index - 1 } },
                      { onError },
                    );
                  }}
                >
                  <ArrowUpIcon />
                </IconButton>
                <IconButton
                  label={t("down", { name: category.name })}
                  variant="ghost"
                  size="sm"
                  focusableWhenDisabled
                  disabled={index === ofKind.length - 1}
                  pending={movingTo(category.id) === index + 1}
                  onClick={() => {
                    writes.update.mutate(
                      { id: category.id, patch: { sortOrder: index + 1 } },
                      { onError },
                    );
                  }}
                >
                  <ArrowDownIcon />
                </IconButton>
                {/* Only spending categories: the charts that compare categories (the planned-against-actual bars,
                    the donut, Home's pace line) show spending alone (#1820). */}
                {kind === "expense" && (
                  <span className="flex items-center gap-2 text-caption text-text-muted">
                    <Switch
                      aria-label={t("leaveOutOf", { name: category.name })}
                      checked={!category.inCharts}
                      onCheckedChange={(leave) => {
                        writes.update.mutate(
                          { id: category.id, patch: { inCharts: !leave } },
                          { onError },
                        );
                      }}
                    />
                    <span aria-hidden>{t("leaveOut")}</span>
                  </span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  pending={writes.remove.isPending && writes.remove.variables.id === category.id}
                  onClick={() => {
                    writes.remove.mutate({ id: category.id }, { onError });
                  }}
                >
                  {t("archive")}
                </Button>
              </li>
            ))}
          </ul>
        );
      })}
      <AddCategory
        pending={writes.create.isPending}
        onAdd={(kind, name, icon) => {
          writes.create.mutate({ kind, name, icon }, { onError });
        }}
      />
      {archived.length > 0 && (
        <details className="text-body">
          <summary className="cursor-pointer text-caption font-semibold text-text-muted">
            {t("archived", { count: archived.length })}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {archived.map((category) => (
              <ArchivedRow
                key={category.id}
                category={category}
                pending={writes.update.isPending && writes.update.variables.id === category.id}
                onRestore={() => {
                  writes.update.mutate(
                    { id: category.id, patch: { archived: false } },
                    { onError },
                  );
                }}
              />
            ))}
          </ul>
        </details>
      )}
      {failed && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {t("failed")}
        </p>
      )}
    </section>
  );
}

/**
 * The row that adds a category: its kind, icon, and name.
 *
 * @param props - The row.
 * @param props.pending - The last one added is on its way.
 * @param props.onAdd - Adds it, last of its kind.
 */
function AddCategory({
  pending,
  onAdd,
}: {
  readonly pending: boolean;
  readonly onAdd: (kind: BudgetCategoryKind, name: string, icon: BudgetIcon | null) => void;
}) {
  const t = useTranslations("app.budget.categories");
  const [kind, setKind] = useState<BudgetCategoryKind>("expense");
  const [icon, setIcon] = useState<BudgetIcon | null>(null);
  const [name, setName] = useState("");
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === "") return;
        onAdd(kind, name.trim(), icon);
        setName("");
        setIcon(null);
      }}
    >
      <SelectField
        label={t("kind")}
        value={kind}
        onValueChange={setKind}
        options={[
          { value: "expense", label: t("expense") },
          { value: "income", label: t("income") },
        ]}
      />
      <IconPicker value={icon} label={t("newIcon")} onChange={setIcon} className="size-9" />
      <Input
        aria-label={t("newName")}
        placeholder={t("newName")}
        value={name}
        className="h-9 max-w-xs flex-1"
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <Button type="submit" variant="outline" pending={pending}>
        {t("add")}
      </Button>
    </form>
  );
}

/**
 * An archived category, with Bring back.
 *
 * @param props - The row.
 * @param props.category - The category.
 * @param props.pending - It's being brought back.
 * @param props.onRestore - Brings it back.
 */
function ArchivedRow({
  category,
  pending,
  onRestore,
}: {
  readonly category: BudgetCategory;
  readonly pending: boolean;
  readonly onRestore: () => void;
}) {
  const t = useTranslations("app.budget.categories");
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2">
        <CategoryIcon icon={category.icon} />
        {category.name}
      </span>
      <Button type="button" variant="ghost" size="sm" pending={pending} onClick={onRestore}>
        {t("restore")}
      </Button>
    </li>
  );
}
