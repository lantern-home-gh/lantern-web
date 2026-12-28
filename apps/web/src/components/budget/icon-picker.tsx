// icon-picker.tsx: choosing a budget category's icon: a button showing the icon chosen, opening a grid of the icons
// to pick from, each named for screen readers (#1721).
"use client";

import { BUDGET_ICONS, type BudgetIcon } from "@app/shared";
import { useTranslations } from "next-intl";
import { CategoryIcon } from "@/components/budget/category-icon";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * The picker.
 *
 * @param props - The icon chosen, the button's label, and what to do with a choice.
 * @param props.value - The icon chosen, or null for the default tag.
 * @param props.label - The button's accessible name, such as "Groceries's icon"; the icon's own name follows it.
 * @param props.onChange - Called with the icon picked.
 * @param props.className - Classes for the button.
 */
export function IconPicker({
  value,
  label,
  onChange,
  className,
}: {
  readonly value: BudgetIcon | null;
  readonly label: string;
  readonly onChange: (icon: BudgetIcon) => void;
  readonly className?: string;
}) {
  const t = useTranslations("app.budget.icons");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className={cn("shrink-0", className)}
            aria-label={`${label}: ${t(value ?? "tag")}`}
          />
        }
      >
        <CategoryIcon icon={value} className="text-text" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="grid w-auto grid-cols-6 gap-1 p-2">
        {BUDGET_ICONS.map((icon) => (
          <DropdownMenuItem
            key={icon}
            aria-label={t(icon)}
            title={t(icon)}
            className={cn(
              "flex size-9 items-center justify-center p-0",
              icon === value && "bg-accent text-accent-foreground",
            )}
            onClick={() => {
              onChange(icon);
            }}
          >
            <CategoryIcon icon={icon} className="text-current" />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
