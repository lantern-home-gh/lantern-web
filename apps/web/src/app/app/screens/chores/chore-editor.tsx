// chore-editor.tsx: a chore made or changed in a dialog (the canvas's Chore editor board): the chore form with Save
// and Cancel, and Delete, which asks first, for a stored chore.
"use client";

import { ApiError, newUuidv7, type Chore, type Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  choreDraftError,
  choreDraftOf,
  choreUpdateOf,
  emptyChoreDraft,
  newChoreBody,
  restartsTurns,
  type ChoreDraft,
  type ChoreDraftError,
} from "@/components/chores/chore-draft";
import { ChoreForm } from "@/components/chores/chore-form";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { recheckedError } from "@/lib/draft-error";
import { useHousehold, usePointsOn } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { ConfirmDialog } from "../family/dialogs";
import { useChoreEdits } from "./chore-edits";

/** Why a save failed, as the editor words it. */
type Failure = "invalid_schedule" | "unknown_member" | "unavailable";

/**
 * A save's failure.
 *
 * @param error - What the write rejected with.
 * @returns The message's key: a schedule or an assignee the server refused, or anything else.
 */
function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.problem.code === "invalid_schedule") return "invalid_schedule";
    if (error.problem.code === "unknown_member") return "unknown_member";
  }
  return "unavailable";
}

export interface ChoreEditorProps {
  /** The chore as it is now, or null for a new one. The editor keeps the one it opened with. */
  readonly chore: Chore | null;
  /** Who can do chores: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** Whether Delete shows (`records.delete`). */
  readonly canDelete: boolean;
  /** Called when the editor closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The editor, open from the moment it mounts: the screen mounts one per chore it opens. Saving sends a new chore with
 * an id minted here, or only what changed since it opened, and closes; a failure stays open, saying why.
 */
export function ChoreEditor({ chore, members, canDelete, onClose }: ChoreEditorProps) {
  const t = useTranslations("app.chores.editor");
  const household = useHousehold();
  const pointsOn = usePointsOn();
  const today = useNow(household.data?.timezone ?? "UTC").toPlainDate();
  // The chore as the editor opened it, which a change is worked out against: the live one refetches on change notices,
  // so a field changed elsewhere meanwhile would look edited here and be sent back as it was.
  const [base] = useState(chore);
  const [draft, setDraft] = useState<ChoreDraft>(() =>
    base === null ? emptyChoreDraft(today) : choreDraftOf(base),
  );
  const [error, setError] = useState<ChoreDraftError | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Minted once, so a save tried again makes one chore.
  const [id] = useState(newUuidv7);
  const edits = useChoreEdits();
  const busy = edits.create.isPending || edits.update.isPending;
  const change = (next: ChoreDraft) => {
    setDraft(next);
    setError(recheckedError(error, next, choreDraftError));
  };

  const save = async () => {
    const wrong = choreDraftError(draft);
    setError(wrong);
    if (wrong !== null) return;
    setFailure(null);
    try {
      if (base === null) {
        await edits.create.mutateAsync(newChoreBody(draft, id));
      } else {
        const patch = choreUpdateOf(base, draft);
        if (patch !== null) await edits.update.mutateAsync({ id: base.id, patch });
      }
      onClose();
    } catch (caught) {
      setFailure(failureOf(caught));
    }
  };

  return (
    <>
      <ResponsiveDialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        className="sm:max-w-lg"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle className="text-title">
            {base === null ? t("new") : t("edit")}
          </ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody>
          <ChoreForm
            draft={draft}
            onChange={change}
            members={members}
            today={today}
            weekStart={household.data?.weekStart ?? 0}
            hourCycle={household.data?.timeFormat === "h24" ? "h24" : "h12"}
            error={error}
            showPoints={pointsOn}
            stored={base !== null}
            restartsTurns={restartsTurns(base, draft)}
          />
          {failure !== null && (
            <p role="alert" className="mt-4 text-body text-member-coral-ink">
              {t(`failures.${failure}`)}
            </p>
          )}
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          {base !== null && canDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-member-coral-ink"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("delete")}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            disabled={busy}
            onClick={() => {
              // Its failures are caught and shown in the editor.
              save().catch(() => undefined);
            }}
          >
            {t("save")}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialog>
      {base !== null && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title={t("deleteTitle", { title: (chore ?? base).title })}
          description={t("deleteDescription")}
          confirmLabel={t("delete")}
          onConfirm={async () => {
            await edits.remove.mutateAsync({ id: base.id });
            onClose();
          }}
        />
      )}
    </>
  );
}
