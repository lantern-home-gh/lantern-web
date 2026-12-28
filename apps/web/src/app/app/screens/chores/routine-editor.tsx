// routine-editor.tsx: a routine made or changed in a dialog, as chores are: the routine form with Save and Cancel, and
// Delete, which asks first, for a stored routine.
"use client";

import { newUuidv7, type Member, type Routine } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  emptyRoutineDraft,
  newRoutineBody,
  routineDraftError,
  routineDraftOf,
  routineUpdateOf,
  type RoutineDraft,
  type RoutineDraftError,
} from "@/components/chores/routine-draft";
import { RoutineForm } from "@/components/chores/routine-form";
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
import { ConfirmDialog } from "../family/dialogs";
import { useChoreEdits } from "./chore-edits";
import { routineSaveFailure, type RoutineSaveFailure } from "./write-failures";

export interface RoutineEditorProps {
  /** The routine as it is now, or null for a new one. The editor keeps the one it opened with. */
  readonly routine: Routine | null;
  /** Whose it can be: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** Whether Delete shows (`records.delete`). */
  readonly canDelete: boolean;
  /** Called when the editor closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The editor, open from the moment it mounts: the screen mounts one per routine it opens. Saving sends a new routine
 * with an id minted here, or only what changed since it opened, and closes; a failure stays open, saying why.
 */
export function RoutineEditor({ routine, members, canDelete, onClose }: RoutineEditorProps) {
  const t = useTranslations("app.chores.routineEditor");
  const household = useHousehold();
  const pointsOn = usePointsOn();
  // The routine as the editor opened it, which a change is worked out against: the live one refetches on change
  // notices, so a field changed elsewhere meanwhile would look edited here and be sent back as it was.
  const [base] = useState(routine);
  const [draft, setDraft] = useState<RoutineDraft>(() =>
    base === null ? emptyRoutineDraft() : routineDraftOf(base),
  );
  const [error, setError] = useState<RoutineDraftError | null>(null);
  const [failure, setFailure] = useState<RoutineSaveFailure | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Minted once, so a save tried again makes one routine.
  const [id] = useState(newUuidv7);
  const edits = useChoreEdits();
  const busy = edits.createRoutine.isPending || edits.updateRoutine.isPending;
  const change = (next: RoutineDraft) => {
    setDraft(next);
    setError(recheckedError(error, next, routineDraftError));
  };

  const save = async () => {
    const wrong = routineDraftError(draft);
    setError(wrong);
    if (wrong !== null) return;
    setFailure(null);
    try {
      if (base === null) {
        await edits.createRoutine.mutateAsync(newRoutineBody(draft, id));
      } else {
        const patch = routineUpdateOf(base, draft);
        if (patch !== null) await edits.updateRoutine.mutateAsync({ id: base.id, patch });
      }
      onClose();
    } catch (caught) {
      setFailure(routineSaveFailure(caught));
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
          <RoutineForm
            draft={draft}
            onChange={change}
            members={members}
            weekStart={household.data?.weekStart ?? 0}
            hourCycle={household.data?.timeFormat === "h24" ? "h24" : "h12"}
            error={error}
            showPoints={pointsOn}
            stored={base !== null}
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
          title={t("deleteTitle", { name: (routine ?? base).name })}
          description={t("deleteDescription")}
          confirmLabel={t("delete")}
          onConfirm={async () => {
            await edits.removeRoutine.mutateAsync({ id: base.id });
            onClose();
          }}
        />
      )}
    </>
  );
}
