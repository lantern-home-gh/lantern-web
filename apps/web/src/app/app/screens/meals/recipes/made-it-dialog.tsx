// made-it-dialog.tsx: Made it: records a day a recipe was made, today unless changed and never a day still to come,
// with an optional note for next time ("Kids loved it").
"use client";

import { Temporal } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { DateField } from "@/components/date-field";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useHousehold } from "@/lib/queries";
import { FormDialog } from "../../family/dialogs";

export interface MadeItDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The recipe's title, for the description. */
  readonly title: string;
  /** The household's today: the day offered, and the last one allowed. */
  readonly today: Temporal.PlainDate;
  /** Records it; a rejection shows as the dialog's failure line. */
  readonly onSave: (date: Temporal.PlainDate, note: string | null) => Promise<void>;
}

/**
 * The dialog. It starts from today with no note; the page gives it a new `key` each time it opens.
 *
 * Side effects: none of its own; `onSave` writes.
 */
export function MadeItDialog({ open, onOpenChange, title, today, onSave }: MadeItDialogProps) {
  const t = useTranslations("app.recipes.madeIt");
  const locale = useLocale();
  const household = useHousehold();
  const noteId = useId();
  const [date, setDate] = useState(today.toString());
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<"required" | "future" | null>(null);
  const chosen = (): Temporal.PlainDate | null => {
    try {
      return date === "" ? null : Temporal.PlainDate.from(date);
    } catch {
      return null;
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("title")}
      description={t("description", { title })}
      submitLabel={t("save")}
      validate={() => {
        const day = chosen();
        const found =
          day === null ? "required" : Temporal.PlainDate.compare(day, today) > 0 ? "future" : null;
        setProblem(found);
        return found === null;
      }}
      onSubmit={async () => {
        const day = chosen();
        if (day === null) return;
        await onSave(day, note.trim() === "" ? null : note.trim());
      }}
    >
      <DateField
        label={t("date")}
        value={date}
        onValueChange={(value) => {
          setDate(value);
          setProblem(null);
        }}
        weekStart={household.data?.weekStart ?? 0}
        locale={locale}
        pickLabel={t("pickDate")}
        error={
          problem === null ? undefined : t(problem === "required" ? "dateRequired" : "futureDate")
        }
      />
      <Field>
        <FieldLabel htmlFor={noteId}>{t("note")}</FieldLabel>
        <Textarea
          id={noteId}
          value={note}
          maxLength={500}
          placeholder={t("notePlaceholder")}
          onChange={(event) => {
            setNote(event.target.value);
          }}
        />
      </Field>
    </FormDialog>
  );
}
