// item-editor.tsx: an item's editor, a dialog over Lists or To-dos: its text, who it's for, an amount and unit, a
// to-do's due day, time, and note, and a grocery item's note, store, Always buy here, and dates.
"use client";

import {
  UNIT_CODES,
  itemName,
  type ListItem,
  type ListItemUpdate,
  type Member,
  type Store,
  type UnitCode,
} from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { DateField } from "@/components/date-field";
import { AlwaysBuyHereSwitch } from "@/components/lists/always-buy-here";
import { StoreSelect } from "@/components/lists/store-select";
import { MemberPicker } from "@/components/member-picker";
import { SelectField } from "@/components/select-field";
import { TextField } from "@/components/text-field";
import { TimeField } from "@/components/time-field";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useHousehold, useProducts } from "@/lib/queries";
import { FormDialog, dialogOf } from "../family/dialogs";
import { alwaysBuyHere, pressAlwaysBuyHere, type AlwaysBuyHere } from "./always-buy";
import { MAX_ITEM_TEXT, diffDraft, draftOf, type DraftError, type ItemDraft } from "./edit";
import { useProductDates } from "./product-dates";
import { useUpdateProduct } from "./product-writes";

export interface ItemEditorProps {
  /** The item as it is now. The editor keeps the one it opened with, and saves what differs from that. */
  readonly item: ListItem;
  /** Who an item can be for. */
  readonly members: readonly Member[];
  /** Whether it is a to-do, which has a due day, a time, a note, and any number of people (LST-8). */
  readonly todo?: boolean;
  /** Whether it has a note without a due day, as a grocery item does ("large", LST-10). */
  readonly note?: boolean;
  /** The household's stores, for a grocery item, which can be for one of them (LST-9); none hides the choice. */
  readonly stores?: readonly Store[];
  /**
   * Whether Always buy here can give the item's product its store at once: an adult or admin (`activities.write`,
   * MEM-1). Without it or `requestPin`, the switch doesn't show.
   */
  readonly canManage?: boolean;
  /** On a display without an elevated adult, asks for a PIN and runs Always buy here once elevated (DSP-4). */
  readonly requestPin?: (then: () => void) => void;
  /** Called with the fields changed since the editor opened; the screen queues them. */
  readonly onSave: (patch: Omit<ListItemUpdate, "category">) => void;
  /**
   * Where the focus goes as it closes: the item's menu, which opened it, wherever its row is by then (#1394). The menu
   * itself has closed since, taking the control chosen in it along.
   */
  readonly focusAfter: () => HTMLElement | null;
  /** Called when the editor closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The editor, open while mounted: a dialog, or a sheet from the bottom on a phone. Save, or Enter in a one-line field,
 * hands on what changed and closes; Cancel, Escape, a press outside, or the sheet's swipe closes it with nothing
 * changed (`docs/decisions/2064-item-editor-dialog.md`).
 *
 * Side effects: Always buy here, beside a grocery item's store, changes its product's store at once (PATCH
 * /products/:id, online only, LST-9), which moves the product's unchecked items on every list; the board follows
 * through the change notices. Cancel doesn't undo it.
 */
export function ItemEditor({
  item,
  members,
  todo = false,
  note = false,
  stores = [],
  canManage = false,
  requestPin,
  onSave,
  focusAfter,
  onClose,
}: ItemEditorProps) {
  const t = useTranslations("app.lists.item");
  const units = useTranslations("units");
  const locale = useLocale();
  const household = useHousehold().data;
  const products = useProducts(item.product != null);
  const dates = useProductDates();
  const product = products.data?.find((entry) => entry.id === item.product?.id);
  // The item as the editor opened it, which a change is worked out against: the board refetches on change notices, so
  // a store or people changed elsewhere meanwhile would look edited here and be sent back as they were.
  const [base] = useState(item);
  const [draft, setDraft] = useState<ItemDraft>(() => draftOf(base));
  const [error, setError] = useState<DraftError | null>(null);
  const updateProduct = useUpdateProduct();
  const [productFailed, setProductFailed] = useState(false);
  const textRef = useRef<HTMLInputElement>(null);
  const noteId = useId();
  const always =
    product !== undefined && (canManage || requestPin !== undefined)
      ? alwaysBuyHere(product, draft.storeId, stores)
      : null;

  const pressAlways = (state: AlwaysBuyHere) => {
    if (product === undefined) return;
    const { id } = product;
    const press = pressAlwaysBuyHere(state, item.checked);
    // The choice when pressed; a PIN dialog in between is modal, so it can't change before `run`.
    const previous = draft.storeId;
    const run = () => {
      setProductFailed(false);
      // The server moves this item with the product's others, so the choice follows as soon as it's pressed: a save
      // while the change is under way then doesn't pin the item back, whether or not the board has refreshed, and a
      // store chosen meanwhile isn't overwritten when it ends.
      if (press.freesItem) setDraft((current) => ({ ...current, storeId: null }));
      updateProduct.mutateAsync({ id, body: { storeId: press.productStoreId } }).catch(() => {
        setProductFailed(true);
        // Nothing moved: the choice goes back, unless another store was chosen meanwhile.
        if (press.freesItem) {
          setDraft((current) =>
            current.storeId === null ? { ...current, storeId: previous } : current,
          );
        }
      });
    };
    if (canManage) run();
    else requestPin?.(run);
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        // NOTE: Escape in the PIN dialog that Always buy here puts over this one reaches both, since neither is inside
        // the other. It's meant for the one holding the focus.
        const focused = dialogOf(document.activeElement);
        if (!open && (focused === null || focused === dialogOf(textRef.current))) onClose();
      }}
      title={t("editTitle", { text: itemName(item) })}
      submitLabel={t("save")}
      validate={() => {
        const result = diffDraft(base, draft);
        setError(result.ok ? null : result.error);
        return result.ok;
      }}
      onSubmit={() => {
        const result = diffDraft(base, draft);
        if (result.ok && result.patch !== null) onSave(result.patch);
        return Promise.resolve();
      }}
      focusAfterClose={focusAfter}
      initialFocus={() =>
        // NOTE: on a touch screen a focused field raises the keyboard over the fields below it (#521), so the dialog
        // takes the focus itself, and a field raises the keyboard once it's tapped.
        window.matchMedia("(pointer: coarse)").matches
          ? (dialogOf(textRef.current) ?? true)
          : textRef.current
      }
    >
      <TextField
        ref={textRef}
        label={t("text")}
        value={draft.text}
        maxLength={MAX_ITEM_TEXT}
        enterKeyHint="done"
        autoComplete="off"
        error={
          error === "text"
            ? t("errors.text")
            : error === "textLength"
              ? t("errors.textLength", { max: MAX_ITEM_TEXT })
              : undefined
        }
        onChange={(event) => {
          setDraft({ ...draft, text: event.target.value });
        }}
      />
      {/* A to-do has a due day, never an amount (#618); one that came with an amount keeps it, since an edit sends only
          what changed. */}
      {!todo && (
        <div className="grid grid-cols-2 gap-2">
          <TextField
            label={t("quantity")}
            value={draft.quantity}
            inputMode="decimal"
            autoComplete="off"
            error={error === "quantity" ? t("errors.quantity") : undefined}
            onChange={(event) => {
              setDraft({ ...draft, quantity: event.target.value });
            }}
          />
          <SelectField<UnitCode | "">
            label={t("unit")}
            value={draft.unit ?? ""}
            onValueChange={(value) => {
              setDraft({ ...draft, unit: value === "" ? null : value });
            }}
            options={[
              { value: "", label: t("noUnit") },
              ...UNIT_CODES.map((code) => ({ value: code, label: units(code, { count: 2 }) })),
            ]}
          />
        </div>
      )}
      <MemberPicker
        label={t("assignee")}
        members={members}
        selected={draft.assigneeIds}
        onChange={(ids) => {
          // A to-do takes everyone pressed. Anything else takes one person at most: the newly pressed one, or nobody
          // when the chosen one is pressed again.
          const one = ids.find((id) => !draft.assigneeIds.includes(id));
          setDraft({ ...draft, assigneeIds: todo ? ids : one === undefined ? [] : [one] });
        }}
      />
      {todo && (
        // minmax(0, 1fr): two columns that never grow past their half for an input's own width.
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-2">
          <DateField
            label={t("dueDate")}
            value={draft.dueDate}
            error={error === "dueDate" ? t("errors.dueDate") : undefined}
            onValueChange={(dueDate) => {
              // A time needs a day, so clearing the day clears the time too, as the server would.
              setDraft({ ...draft, dueDate, dueTime: dueDate === "" ? "" : draft.dueTime });
            }}
            weekStart={household?.weekStart ?? 1}
            locale={locale}
            pickLabel={t("pickDueDate")}
            clearLabel={t("clearDueDate")}
          />
          <TimeField
            label={t("dueTime")}
            value={draft.dueTime}
            error={error === "dueTime" ? t("errors.dueTime") : undefined}
            onValueChange={(dueTime) => {
              setDraft({ ...draft, dueTime });
            }}
            locale={locale}
            hourCycle={household?.timeFormat ?? "h24"}
            pickLabel={t("pickDueTime")}
            clearLabel={t("clearDueTime")}
          />
        </div>
      )}
      {(todo || note) && (
        <Field>
          <FieldLabel htmlFor={noteId}>{t("note")}</FieldLabel>
          <Textarea
            id={noteId}
            value={draft.note}
            onChange={(event) => {
              setDraft({ ...draft, note: event.target.value });
            }}
          />
        </Field>
      )}
      {stores.length > 0 && (
        <StoreSelect
          label={t("store")}
          anyLabel={t("anyStore")}
          stores={stores}
          value={draft.storeId}
          onChange={(storeId) => {
            setDraft({ ...draft, storeId });
          }}
        />
      )}
      {always !== null && product !== undefined && (
        <AlwaysBuyHereSwitch
          label={t("alwaysHere")}
          description={t(always.on ? "alwaysHereOn" : "alwaysHereOff", {
            product: product.name,
            store: stores.find((store) => store.id === always.storeId)?.name ?? "",
          })}
          checked={always.on}
          disabled={updateProduct.isPending}
          error={productFailed ? t("alwaysHereFailed") : undefined}
          onCheckedChange={() => {
            pressAlways(always);
          }}
        />
      )}
      {product !== undefined && <p className="text-caption text-text-muted">{dates(product)}</p>}
    </FormDialog>
  );
}
