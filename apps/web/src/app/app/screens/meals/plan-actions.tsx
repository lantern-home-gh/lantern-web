// plan-actions.tsx: the Meals week's Plan menu: Repeat last week, Save week as template, Apply a template (a submenu
// of the household's templates), Manage templates, and Meal slots; and the dialog that names a template.
"use client";

import {
  CalendarSyncIcon,
  ChevronDownIcon,
  CopyIcon,
  LayoutListIcon,
  LockIcon,
  Rows3Icon,
  SaveIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useState } from "react";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FormDialog } from "../family/dialogs";
import type { PlanMenuEntry } from "./plan-menu";

export interface PlanMenuProps {
  /** The items to show (`planMenuItems`). */
  readonly entries: readonly PlanMenuEntry[];
  /** The household's templates by name; undefined while they load. */
  readonly templates: readonly { readonly id: string; readonly name: string }[] | undefined;
  /** Runs an item; Apply a template names the template chosen. */
  readonly onSelect: (entry: PlanMenuEntry, templateId?: string) => void;
  /** Meals an item adds are on their way: the button spins, since the menu has closed by then. */
  readonly pending?: boolean;
}

/**
 * The menu: a Plan button opening the items, Apply a template opening its own list. Items that ask for a PIN first
 * (on a display) end with a lock, and unavailable ones (Save week as template on an empty week) show disabled.
 */
export function PlanMenu({ entries, templates, onSelect, pending = false }: PlanMenuProps) {
  const t = useTranslations("app.meals.plan");
  if (entries.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="bg-surface font-semibold" pending={pending} />}
      >
        {t("menu")}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-56">
        <DropdownMenuGroup>
          {entries.map((entry) =>
            entry.item === "applyTemplate" ? (
              <DropdownMenuSub key={entry.item}>
                <DropdownMenuSubTrigger>
                  <CalendarSyncIcon />
                  {t("apply")}
                  {entry.guarded && <LockIcon aria-hidden className="ml-auto" />}
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="min-w-48">
                  {templates === undefined || templates.length === 0 ? (
                    <DropdownMenuItem disabled>
                      {templates === undefined ? t("loading") : t("noTemplates")}
                    </DropdownMenuItem>
                  ) : (
                    templates.map((template) => (
                      <DropdownMenuItem
                        key={template.id}
                        onClick={() => {
                          onSelect(entry, template.id);
                        }}
                      >
                        {template.name}
                      </DropdownMenuItem>
                    ))
                  )}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            ) : (
              <Fragment key={entry.item}>
                {/* The pages after the writes. */}
                {entry.item === "manageTemplates" && <DropdownMenuSeparator />}
                <DropdownMenuItem
                  disabled={entry.disabled}
                  onClick={() => {
                    onSelect(entry);
                  }}
                >
                  {entry.item === "repeat" ? (
                    <CopyIcon />
                  ) : entry.item === "saveTemplate" ? (
                    <SaveIcon />
                  ) : entry.item === "manageTemplates" ? (
                    <LayoutListIcon />
                  ) : (
                    <Rows3Icon />
                  )}
                  {entry.item === "repeat"
                    ? t("repeat")
                    : entry.item === "saveTemplate"
                      ? t("save")
                      : entry.item === "manageTemplates"
                        ? t("manage")
                        : t("slots")}
                  {entry.guarded && <LockIcon aria-hidden className="ml-auto" />}
                </DropdownMenuItem>
              </Fragment>
            ),
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export interface SaveTemplateDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Saves the week under the name; a rejection shows as the dialog's failure line. */
  readonly onSave: (name: string) => Promise<void>;
}

/**
 * Naming the week's template. The week shows a new one each time it opens, so the name starts empty.
 *
 * Side effects: none of its own; `onSave` writes.
 */
export function SaveTemplateDialog({ open, onOpenChange, onSave }: SaveTemplateDialogProps) {
  const t = useTranslations("app.meals.plan");
  const [name, setName] = useState("");
  const [missing, setMissing] = useState(false);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("saveTitle")}
      description={t("saveDescription")}
      submitLabel={t("saveSubmit")}
      validate={() => {
        setMissing(name.trim() === "");
        return name.trim() !== "";
      }}
      onSubmit={() => onSave(name.trim())}
    >
      <TextField
        label={t("name")}
        value={name}
        maxLength={60}
        autoComplete="off"
        placeholder={t("namePlaceholder")}
        onChange={(event) => {
          setName(event.target.value);
        }}
        error={missing ? t("nameRequired") : undefined}
      />
    </FormDialog>
  );
}
