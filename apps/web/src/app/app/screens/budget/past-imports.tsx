// past-imports.tsx: the statements imported before, under Budget → Import: each one's file, account, when, and what
// it added and skipped, with Undo import after a confirmation.
"use client";

import type { BudgetImport, BudgetImportsResponse } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useHousehold } from "@/lib/queries";
import { ConfirmDialog } from "../family/dialogs";
import { useUndoImport } from "./budget-writes";

/**
 * The past imports (BUD-7), newest first.
 *
 * @param props - The imports.
 * @param props.data - The person's accounts and imports, from `useBudgetImports`.
 */
export function PastImports({ data }: { readonly data: BudgetImportsResponse }) {
  const t = useTranslations("app.budget.import");
  const locale = useLocale();
  const timeZone = useHousehold().data?.timezone ?? "UTC";
  const undo = useUndoImport();
  const [undoing, setUndoing] = useState<BudgetImport | null>(null);
  // Undo takes its button away (the import shows as undone), so the focus goes to the list's heading.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const accounts = new Map(data.accounts.map((account) => [account.id, account.name]));
  const when = (entry: BudgetImport) =>
    entry.createdAt
      .toZonedDateTimeISO(timeZone)
      .toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

  return (
    <section aria-labelledby="past-imports" className="flex flex-col gap-2">
      <h2 id="past-imports" ref={headingRef} tabIndex={-1} className="text-heading">
        {t("pastTitle")}
      </h2>
      {data.imports.length === 0 ? (
        <p className="text-body text-text-muted">{t("pastNone")}</p>
      ) : (
        <ul aria-label={t("pastTitle")} className="flex flex-col divide-y divide-border">
          {data.imports.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-3 py-2 text-body">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{entry.fileName}</span>
                <span className="text-caption text-text-muted">
                  {[
                    accounts.get(entry.accountId) ?? "",
                    when(entry),
                    t("counts", { added: entry.added, skipped: entry.skipped }),
                  ]
                    .filter((part) => part !== "")
                    .join(" · ")}
                </span>
              </span>
              {entry.undoneAt === null ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setUndoing(entry);
                  }}
                >
                  {t("undo")}
                </Button>
              ) : (
                <span className="text-caption text-text-muted">{t("undone")}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={undoing !== null}
        onOpenChange={(open) => {
          if (!open) setUndoing(null);
        }}
        title={t("undoTitle")}
        description={t("undoDescription", { count: undoing?.added ?? 0 })}
        confirmLabel={t("undo")}
        onConfirm={async () => {
          if (undoing === null) return;
          await undo.mutateAsync({ id: undoing.id });
          toast(t("undoneToast"));
        }}
        focusAfterConfirm={() => headingRef.current}
      />
    </section>
  );
}
