// import-correction-ask.tsx: the recipe editor's question after a corrected import: the dialog, sending the report, and
// what each refusal says.

// FB-5. The editor opens it once a save has corrected what was read and the household doesn't send corrections by
// itself; Send posts through this server, online only, and every way out goes on to the recipe.
"use client";

import { ApiError, IMPORT_REPORT_ERROR_CODES, type ImportedText } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { ImportCorrectionDialog } from "@/components/meals/import-correction-dialog";
import { useOffline } from "@/lib/connectivity";
import { useSendImportReport } from "./recipe-writes";

/** What the editor asks about: the saved recipe and both versions. */
export interface CorrectionAsk {
  readonly recipeId: string;
  readonly read: ImportedText;
  readonly saved: ImportedText;
}

/**
 * The question, open from when it's mounted until it's answered.
 *
 * Side effects: Send posts the report (POST /recipes/import-reports) and toasts once it's sent.
 *
 * @param props - What to ask about, and what to do once it's answered.
 * @param props.ask - The saved recipe and both versions.
 * @param props.onDone - Called once it's sent, or Not now or any close ends it: the editor goes on to the recipe.
 * @returns The dialog.
 */
export function ImportCorrectionAsk({
  ask,
  onDone,
}: {
  readonly ask: CorrectionAsk;
  readonly onDone: () => void;
}) {
  const t = useTranslations("app.recipes.importCorrection");
  const offline = useOffline();
  const send = useSendImportReport();
  const [note, setNote] = useState("");
  const [failure, setFailure] = useState<string | null>(null);

  const run = async () => {
    setFailure(null);
    try {
      const trimmed = note.trim();
      await send.mutateAsync({
        recipeId: ask.recipeId,
        ...(trimmed === "" ? {} : { note: trimmed }),
      });
      toast(t("sent"));
      onDone();
    } catch (error) {
      const code = error instanceof ApiError ? error.problem.code : undefined;
      const known = IMPORT_REPORT_ERROR_CODES.find((candidate) => candidate === code);
      setFailure(t(`failures.${known ?? "report_not_sent"}`));
    }
  };

  return (
    <ImportCorrectionDialog
      open
      onOpenChange={(open) => {
        if (!open && !send.isPending) onDone();
      }}
      read={ask.read}
      saved={ask.saved}
      note={note}
      onNoteChange={setNote}
      onSend={() => {
        void run();
      }}
      sending={send.isPending}
      offline={offline}
      failure={failure}
    />
  );
}
