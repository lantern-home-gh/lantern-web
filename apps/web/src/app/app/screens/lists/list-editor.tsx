// list-editor.tsx: making or changing a list in a dialog over the Lists screen: its name, colour, icon, and type. The
// default Grocery list keeps its type. Saves are queued writes, so a list can be made offline.
"use client";

import {
  LIST_ICONS,
  LIST_TYPES,
  type ListUpdate,
  type ListType,
  type MemberColor,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { ColorPicker } from "@/components/color-picker";
import { SegmentedControl } from "@/components/segmented-control";
import { TextField } from "@/components/text-field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ListView } from "@/lib/offline-lists";
import { useListWrites } from "@/lib/offline-writes-lists";
import { FormDialog } from "../family/dialogs";
import { nextColor } from "../family/form";

type ListIcon = (typeof LIST_ICONS)[number];

export interface ListEditorProps {
  /** The list being changed, or none for a new one. */
  readonly list: ListView | undefined;
  /** Every list, for a new one's first free colour. */
  readonly lists: readonly ListView[];
  /** The types it offers, in order; with one, it offers no choice (To-dos makes only to-do lists, LST-8). */
  readonly types?: readonly ListType[];
  /** A new list's type: the first of `types` unless named. */
  readonly defaultType?: ListType;
  /** Called when the dialog closes, with the new list's id when one was made. */
  readonly onClose: (createdId: string | null) => void;
}

/**
 * The list editor, open while mounted: Lists mounts it for `lists/new` and `lists/<id>/edit`, To-dos for `todos/new` and
 * `todos/<id>/edit`.
 *
 * Side effects: queues a list create or update (offline-writes-lists.ts).
 */
export function ListEditor({
  list,
  lists,
  types = LIST_TYPES,
  defaultType = types[0] ?? "generic",
  onClose,
}: ListEditorProps) {
  const t = useTranslations("app.lists.editor");
  const colors = useTranslations("setup.colors");
  const writes = useListWrites();
  const [name, setName] = useState(list?.name ?? "");
  const [color, setColor] = useState<MemberColor>(() => list?.color ?? nextColor(lists));
  const [icon, setIcon] = useState<ListIcon>(list?.icon ?? (defaultType === "todo" ? "✅" : "📝"));
  const [type, setType] = useState<ListType>(list?.type ?? defaultType);
  const [nameError, setNameError] = useState(false);
  const createdRef = useRef<string | null>(null);
  // To-dos' editor, which makes only to-do lists, is worded for them rather than for lists in general.
  const todoOnly = types.length === 1 && types[0] === "todo";

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose(createdRef.current);
      }}
      title={
        list === undefined
          ? t(todoOnly ? "newTodoTitle" : "newTitle")
          : t("editTitle", { name: list.name })
      }
      description={t(todoOnly ? "todoDescription" : "description")}
      submitLabel={list === undefined ? t("create") : t("save")}
      validate={() => {
        const empty = name.trim() === "";
        setNameError(empty);
        return !empty;
      }}
      onSubmit={async () => {
        const fields = { name: name.trim(), color, icon, type };
        if (list === undefined) {
          createdRef.current = await writes.createList(fields);
          return;
        }
        // Only what changed, so a rename made here doesn't undo a colour someone else chose meanwhile.
        const patch: ListUpdate = {};
        if (fields.name !== list.name) patch.name = fields.name;
        if (color !== list.color) patch.color = color;
        if (icon !== list.icon) patch.icon = icon;
        if (type !== list.type) patch.type = type;
        if (Object.keys(patch).length > 0) await writes.updateList(list, patch);
      }}
    >
      <TextField
        label={t("name")}
        value={name}
        maxLength={60}
        autoComplete="off"
        error={nameError ? t("nameRequired") : undefined}
        onChange={(event) => {
          setName(event.target.value);
        }}
      />
      <ColorPicker
        label={t("color")}
        value={color}
        colorName={(value) => colors(value)}
        onValueChange={setColor}
      />
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">{t("icon")}</span>
        <ToggleGroup
          aria-label={t("icon")}
          value={[icon]}
          onValueChange={(values: unknown[]) => {
            // One is always chosen: a tap on the chosen icon reports none, and is ignored.
            const next = values[0];
            if (typeof next === "string") setIcon(next as ListIcon);
          }}
          variant="outline"
          spacing={1}
          className="flex-wrap"
        >
          {LIST_ICONS.map((option) => (
            <ToggleGroupItem
              key={option}
              value={option}
              className="rounded-full bg-surface text-lg aria-pressed:border-ring aria-pressed:ring-2 aria-pressed:ring-ring"
            >
              {option}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      {list?.isDefaultGrocery !== true && types.length > 1 && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">{t("type")}</span>
          <SegmentedControl
            label={t("type")}
            value={type}
            onValueChange={setType}
            options={types.map((value) => ({ value, label: t(`types.${value}`) }))}
          />
        </div>
      )}
    </FormDialog>
  );
}
