// statement-mapping.tsx: the form that says how to read a bank's CSV export: the row holding the column names, which
// columns hold the date, payee, note, and amount, how its dates are written, and its decimal mark.
"use client";

import {
  STATEMENT_DATE_FORMATS,
  type StatementDateFormat,
  type StatementMapping,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { SelectField } from "@/components/select-field";

/** How many of the file's first rows may hold the column names. */
const HEADER_ROWS = 10;

/** Each date format as 31 December 2026 written that way, which says it better than a pattern. */
const DATE_SAMPLES: Readonly<Record<StatementDateFormat, string>> = {
  "YYYY-MM-DD": "2026-12-31",
  "DD/MM/YYYY": "31/12/2026",
  "MM/DD/YYYY": "12/31/2026",
  "DD.MM.YYYY": "31.12.2026",
  "DD-MM-YYYY": "31-12-2026",
  "YYYY/MM/DD": "2026/12/31",
  "DD/MM/YY": "31/12/26",
  "MM/DD/YY": "12/31/26",
};

/** Each decimal mark as a number written with it. */
const DECIMAL_SAMPLES = { ".": "1,234.56", ",": "1.234,56" } as const;

/** The note select's value for no note column. */
const NONE = "none";

/**
 * The mapping form (BUD-7): each column named by the header row's text, so "Paid out" is chosen rather than column 4.
 *
 * @param props - The file and the mapping.
 * @param props.rows - The file's rows, from `readCsv`.
 * @param props.mapping - The mapping shown.
 * @param props.onChange - Called with the whole mapping as one choice changes.
 */
export function StatementMappingForm({
  rows,
  mapping,
  onChange,
}: {
  readonly rows: readonly (readonly string[])[];
  readonly mapping: StatementMapping;
  readonly onChange: (mapping: StatementMapping) => void;
}) {
  const t = useTranslations("app.budget.import");
  const header = rows[mapping.headerRow] ?? [];
  const width = Math.max(
    1,
    ...rows.slice(mapping.headerRow, mapping.headerRow + HEADER_ROWS).map((row) => row.length),
  );
  const columns = Array.from({ length: width }, (_, index) => ({
    value: String(index),
    label:
      header[index] === undefined || header[index] === ""
        ? t("column", { number: index + 1 })
        : header[index],
  }));
  const set = (patch: Partial<StatementMapping>) => {
    onChange({ ...mapping, ...patch });
  };
  const { amount } = mapping;
  const columnField = (label: string, value: number, onValue: (column: number) => void) => (
    <SelectField
      label={label}
      value={String(value)}
      onValueChange={(chosen) => {
        onValue(Number(chosen));
      }}
      options={columns}
    />
  );

  return (
    <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <legend className="mb-1 text-heading">{t("columns")}</legend>
      <p className="text-caption text-text-muted sm:col-span-2 lg:col-span-3">{t("columnsHint")}</p>
      <SelectField
        label={t("headerRow")}
        value={String(mapping.headerRow)}
        onValueChange={(row) => {
          set({ headerRow: Number(row) });
        }}
        options={rows.slice(0, HEADER_ROWS).map((row, index) => ({
          value: String(index),
          label: t("rowLabel", { number: index + 1, cells: row.slice(0, 3).join(", ") }),
        }))}
      />
      {columnField(t("date"), mapping.date, (date) => {
        set({ date });
      })}
      <SelectField
        label={t("dateFormat")}
        value={mapping.dateFormat}
        onValueChange={(dateFormat) => {
          set({ dateFormat });
        }}
        options={STATEMENT_DATE_FORMATS.map((format) => ({
          value: format,
          label: DATE_SAMPLES[format],
        }))}
      />
      {columnField(t("payee"), mapping.payee, (payee) => {
        set({ payee });
      })}
      <SelectField
        label={t("note")}
        value={mapping.note === null ? NONE : String(mapping.note)}
        onValueChange={(note) => {
          set({ note: note === NONE ? null : Number(note) });
        }}
        options={[{ value: NONE, label: t("noNote") }, ...columns]}
      />
      <SelectField
        label={t("amountKind")}
        value={amount.kind}
        onValueChange={(kind) => {
          // Switching keeps the column chosen: the signed column becomes money out, and money out the signed column.
          const first = amount.kind === "signed" ? amount.column : amount.debit;
          set({
            amount:
              kind === "signed"
                ? { kind, column: first, spending: "negative" }
                : { kind, debit: first, credit: Math.min(first + 1, width - 1) },
          });
        }}
        options={[
          { value: "signed", label: t("amountKinds.signed") },
          { value: "columns", label: t("amountKinds.columns") },
        ]}
      />
      {amount.kind === "signed" ? (
        <>
          {columnField(t("amount"), amount.column, (column) => {
            set({ amount: { ...amount, column } });
          })}
          <SelectField
            label={t("spending")}
            value={amount.spending}
            onValueChange={(spending) => {
              set({ amount: { ...amount, spending } });
            }}
            options={[
              { value: "negative", label: t("spendings.negative") },
              { value: "positive", label: t("spendings.positive") },
            ]}
          />
        </>
      ) : (
        <>
          {columnField(t("debit"), amount.debit, (debit) => {
            set({ amount: { ...amount, debit } });
          })}
          {columnField(t("credit"), amount.credit, (credit) => {
            set({ amount: { ...amount, credit } });
          })}
        </>
      )}
      <SelectField
        label={t("decimal")}
        value={mapping.decimal}
        onValueChange={(decimal) => {
          set({ decimal });
        }}
        options={["." as const, "," as const].map((mark) => ({
          value: mark,
          label: DECIMAL_SAMPLES[mark],
        }))}
      />
    </fieldset>
  );
}
