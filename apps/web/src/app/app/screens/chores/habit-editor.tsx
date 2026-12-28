// habit-editor.tsx: a habit made or changed in a dialog, as routines are: the habit form with Save and Cancel, and
// Delete, which asks first, for a stored habit.
"use client";

import { ApiError, newUuidv7, type Habit, type Member } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  emptyHabitDraft,
  habitDraftError,
  habitDraftOf,
  habitUpdateOf,
  newHabitBody,
  type HabitDraft,
  type HabitDraftError,
} from "@/components/chores/habit-draft";
import { HabitForm } from "@/components/chores/habit-form";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { recheckedError } from "@/lib/draft-error";
import { usePointsOn } from "@/lib/queries";
import { ConfirmDialog } from "../family/dialogs";
import { useHabitEdits } from "./habit-edits";

/** Why a save failed, as the editor words it. */
type Failure = "unknown_member" | "unavailable";

export interface HabitEditorProps {
  /** The habit as it is now, or null for a new one. The editor keeps the one it opened with. */
  readonly habit: Habit | null;
  /** Whose it can be: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** Whether Delete shows (`records.delete`). */
  readonly canDelete: boolean;
  /** Called when the editor closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The editor, open from the moment it mounts: the screen mounts one per habit it opens. Saving sends a new habit with
 * an id minted here, or only what changed since it opened, and closes; a failure stays open, saying why.
 *
 * @param props - The habit, the members, whether Delete shows, and what closing does.
 * @param props.habit - The habit as it is now, or null for a new one; the editor keeps the one it opened with.
 * @param props.members - Whose it can be.
 * @param props.canDelete - Whether Delete shows.
 * @param props.onClose - Called when the editor closes.
 */
export function HabitEditor({ habit, members, canDelete, onClose }: HabitEditorProps) {
  const t = useTranslations("app.chores.habitEditor");
  const pointsOn = usePointsOn();
  // The habit as the editor opened it, which a change is worked out against: the live one refetches on change notices,
  // so a field changed elsewhere meanwhile (paused on another device) would look edited here and be sent back.
  const [base] = useState(habit);
  const [draft, setDraft] = useState<HabitDraft>(() =>
    base === null ? emptyHabitDraft() : habitDraftOf(base),
  );
  const [error, setError] = useState<HabitDraftError | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Minted once, so a save tried again makes one habit.
  const [id] = useState(newUuidv7);
  const edits = useHabitEdits();
  const busy = edits.create.isPending || edits.update.isPending;
  const change = (next: HabitDraft) => {
    setDraft(next);
    setError(recheckedError(error, next, habitDraftError));
  };

  const save = async () => {
    const wrong = habitDraftError(draft);
    setError(wrong);
    if (wrong !== null) return;
    setFailure(null);
    try {
      if (base === null) {
        await edits.create.mutateAsync(newHabitBody(draft, id));
      } else {
        const patch = habitUpdateOf(base, draft);
        if (patch !== null) await edits.update.mutateAsync({ id: base.id, patch });
      }
      onClose();
    } catch (caught) {
      setFailure(
        caught instanceof ApiError && caught.problem.code === "unknown_member"
          ? "unknown_member"
          : "unavailable",
      );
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
          <HabitForm
            draft={draft}
            onChange={change}
            members={members}
            error={error}
            stored={base !== null}
            showPoints={pointsOn}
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
          title={t("deleteTitle", { title: (habit ?? base).title })}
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
