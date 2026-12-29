// slots.tsx: the planner's meal slots in the app, at `meals/slots`: each slot's name, colour, whether the week shows
// it, and its place, changed as they're set, and a slot of the household's own added. App only, from the Plan menu.
"use client";

import { ApiError, type MealSlot, type MealSlotUpdate, type MemberColor } from "@app/shared";
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LoadingRows } from "@/components/loading-skeletons";
import { ColorPicker } from "@/components/color-picker";
import { IconButton } from "@/components/icon-button";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { withDateParam } from "@/lib/date-param";
import { navigate, screenPath } from "@/lib/navigation";
import { useMealSlots } from "@/lib/queries";
import { useDocumentTitle } from "@/lib/document-title";
import { nextColor } from "../family/form";
import { useCreateSlot, useUpdateSlot } from "./slot-writes";
import { slotName } from "./week";

export interface SlotRowProps {
  /** The household's own name, or "" for the kind's. */
  readonly name: string;
  /** The kind's name, shown in an empty name field and used while the slot has no name of its own. */
  readonly kindName: string;
  readonly color: MemberColor;
  readonly visible: boolean;
  readonly first: boolean;
  readonly last: boolean;
  /** Saves a name, "" for the kind's; called when the field is left or Enter is pressed. */
  readonly onName: (name: string) => void;
  readonly onColor: (color: MemberColor) => void;
  readonly onVisible: (visible: boolean) => void;
  /** Moves the slot one place up (-1) or down (1). */
  readonly onMove: (by: -1 | 1) => void;
}

/**
 * A slot as a group named for it: its name, colour, whether the week shows it, and its order buttons. The name field
 * starts again from the saved name whenever that changes.
 */
export function SlotRow({
  name,
  kindName,
  color,
  visible,
  first,
  last,
  onName,
  onColor,
  onVisible,
  onMove,
}: SlotRowProps) {
  const t = useTranslations("app.meals.slots");
  const colors = useTranslations("setup.colors");
  const [draft, setDraft] = useState(name);
  // A saved name that changes (this field's rename, or another device's) starts the field again, set during render, as
  // React suggests for state that follows a prop. The row isn't remounted for it, as it once was, since a remount drops
  // the focus from the control the person tabbed on to after renaming (#1396).
  const [saved, setSaved] = useState(name);
  if (name !== saved) {
    setSaved(name);
    setDraft(name);
  }
  const shown = name === "" ? kindName : name;
  const commit = () => {
    if (draft.trim() !== name) onName(draft.trim());
  };
  return (
    <fieldset className="flex flex-col gap-4 rounded-card border border-border bg-surface p-4">
      <legend className="sr-only">{shown}</legend>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <TextField
            label={t("name")}
            value={draft}
            placeholder={kindName}
            maxLength={40}
            autoComplete="off"
            onChange={(event) => {
              setDraft(event.target.value);
            }}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === "Enter") commit();
            }}
          />
        </div>
        <div className="flex h-9 items-center gap-2">
          <Switch
            aria-label={t("visibleLabel", { slot: shown })}
            checked={visible}
            onCheckedChange={(checked: boolean) => {
              onVisible(checked);
            }}
          />
          <span className="text-body">{t("visible")}</span>
        </div>
        <div className="flex gap-1">
          <IconButton
            variant="outline"
            size="sm"
            label={t("up", { slot: shown })}
            disabled={first}
            onClick={() => {
              onMove(-1);
            }}
          >
            <ArrowUpIcon />
          </IconButton>
          <IconButton
            variant="outline"
            size="sm"
            label={t("down", { slot: shown })}
            disabled={last}
            onClick={() => {
              onMove(1);
            }}
          >
            <ArrowDownIcon />
          </IconButton>
        </div>
      </div>
      <ColorPicker
        label={t("color")}
        value={color}
        onValueChange={onColor}
        colorName={(value) => colors(value)}
      />
    </fieldset>
  );
}

/**
 * The page: every slot, hidden ones too, in order, and a field to add one.
 *
 * Side effects: each change is sent as it's made (PATCH /meal-slots/:id), and Add slot adds one (POST /meal-slots).
 */
export function SlotsPage() {
  const t = useTranslations("app.meals.slots");
  useDocumentTitle(t("title"));
  const kinds = useTranslations("meals.slots");
  // The week the page was opened from (`?date=`), which Week leads back to.
  const search = useSearchParams();
  const slots = useMealSlots();
  const update = useUpdateSlot();
  const create = useCreateSlot();
  const [added, setAdded] = useState("");
  const [failure, setFailure] = useState<"lastVisible" | "failed" | null>(null);
  const change = (slot: MealSlot, patch: MealSlotUpdate) => {
    setFailure(null);
    update.mutate(
      { id: slot.id, patch },
      {
        onError: (error) => {
          const code = error instanceof ApiError ? error.problem.code : undefined;
          setFailure(code === "last_visible_slot" ? "lastVisible" : "failed");
        },
      },
    );
  };

  return (
    <section aria-labelledby="slots-title" className="flex max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 id="slots-title" className="text-title">
          {t("title")}
        </h1>
        <Button
          variant="ghost"
          className="font-bold text-primary"
          onClick={() => {
            navigate(withDateParam(screenPath("app", "meals"), search));
          }}
        >
          <ChevronLeftIcon data-icon="inline-start" />
          {t("back")}
        </Button>
      </div>
      <p className="text-body text-text-muted">{t("lead")}</p>
      {failure !== null && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t(failure)}
        </p>
      )}
      {slots.data === undefined ? (
        slots.isPending ? (
          <LoadingRows label={t("loading")} rows={4} circle />
        ) : (
          <p role="status" className="text-body text-text-muted">
            {t("unavailable")}
          </p>
        )
      ) : (
        <>
          {slots.data.map((slot, index, all) => (
            <SlotRow
              key={slot.id}
              name={slot.name ?? ""}
              kindName={slotName({ ...slot, name: null }, (kind) => kinds(kind))}
              color={slot.color}
              visible={slot.visible}
              first={index === 0}
              last={index === all.length - 1}
              onName={(name) => {
                change(slot, { name: name === "" ? null : name });
              }}
              onColor={(color) => {
                change(slot, { color });
              }}
              onVisible={(visible) => {
                change(slot, { visible });
              }}
              onMove={(by) => {
                change(slot, { sortOrder: index + by });
              }}
            />
          ))}
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (added.trim() === "") return;
              setFailure(null);
              create.mutate(
                { name: added.trim(), color: nextColor(slots.data) },
                {
                  onSuccess: () => {
                    setAdded("");
                  },
                  onError: () => {
                    setFailure("failed");
                  },
                },
              );
            }}
          >
            <div className="min-w-0 flex-[1_1_14rem]">
              <TextField
                label={t("newSlot")}
                value={added}
                placeholder={t("newSlotPlaceholder")}
                maxLength={40}
                autoComplete="off"
                onChange={(event) => {
                  setAdded(event.target.value);
                }}
              />
            </div>
            <Button type="submit" pending={create.isPending} disabled={added.trim() === ""}>
              {t("add")}
            </Button>
          </form>
        </>
      )}
    </section>
  );
}
