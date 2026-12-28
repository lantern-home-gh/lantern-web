// store-select.tsx: the store something is for, Any store or one of the household's: a grocery item's in its editor,
// and a product's own on the Products page.
"use client";

import { SelectField } from "@/components/select-field";

export interface StoreSelectProps {
  readonly label: string;
  /** Keeps the label for screen readers only, for a select in a row that already says what it is for. */
  readonly hideLabel?: boolean;
  /** The first option's words, for no store in particular. */
  readonly anyLabel: string;
  /** The household's stores, in its order. */
  readonly stores: readonly { readonly id: string; readonly name: string }[];
  /** The chosen store's id, or null for any store. */
  readonly value: string | null;
  /** Called with the store chosen, or null for any store. */
  readonly onChange: (storeId: string | null) => void;
  readonly disabled?: boolean;
}

/** A `SelectField` of Any store, then the household's stores. */
export function StoreSelect({
  label,
  hideLabel = false,
  anyLabel,
  stores,
  value,
  onChange,
  disabled = false,
}: StoreSelectProps) {
  return (
    <SelectField
      label={label}
      hideLabel={hideLabel}
      value={value ?? ""}
      disabled={disabled}
      onValueChange={(chosen) => {
        onChange(chosen === "" ? null : chosen);
      }}
      options={[
        { value: "", label: anyLabel },
        ...stores.map((store) => ({ value: store.id, label: store.name })),
      ]}
    />
  );
}
