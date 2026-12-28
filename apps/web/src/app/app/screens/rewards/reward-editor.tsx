// reward-editor.tsx: a reward made or changed in a dialog, as chores and routines are: the reward form with Save and
// Cancel, and Delete, which asks first, for a stored reward.
"use client";

import { ApiError, newUuidv7, type Member, type Reward } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import {
  emptyRewardDraft,
  newRewardBody,
  rewardDraftError,
  rewardDraftOf,
  rewardUpdateOf,
  type RewardDraft,
  type RewardDraftError,
} from "@/components/rewards/reward-draft";
import { RewardForm } from "@/components/rewards/reward-form";
import { Button } from "@/components/ui/button";
import { recheckedError } from "@/lib/draft-error";
import { useRewardEdits } from "@/lib/reward-writes";
import { ConfirmDialog } from "../family/dialogs";

/** Why a save failed, as the editor words it. */
type Failure = "unknown_member" | "unknown_photo" | "unavailable";

/**
 * A save's failure.
 *
 * @param error - What the write rejected with.
 * @returns The message's key: a member or a picture the server refused, or anything else.
 */
function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.problem.code === "unknown_member") return "unknown_member";
    if (error.problem.code === "unknown_photo") return "unknown_photo";
  }
  return "unavailable";
}

export interface RewardEditorProps {
  /** The reward as it is now, or null for a new one. The editor keeps the one it opened with. */
  readonly reward: Reward | null;
  /** Who can have rewards: the household's active members, the contributor left out. */
  readonly members: readonly Member[];
  /** Whether Delete shows (`records.delete`). */
  readonly canDelete: boolean;
  /** Called when the editor closes, saved or not. */
  readonly onClose: () => void;
}

/**
 * The editor, open from the moment it mounts: the screen mounts one per reward it opens. Saving sends a new reward
 * with an id minted here, or only what changed since it opened, and closes; a failure stays open, saying why.
 *
 * @param props - The reward, the members, whether Delete shows, and what closing does.
 * @param props.reward - The reward as it is now, or null for a new one; the editor keeps the one it opened with.
 * @param props.members - Who can have rewards.
 * @param props.canDelete - Whether Delete shows.
 * @param props.onClose - Called when the editor closes.
 */
export function RewardEditor({ reward, members, canDelete, onClose }: RewardEditorProps) {
  const t = useTranslations("rewards.editor");
  // The reward as the editor opened it, which a change is worked out against. The live one refetches on change notices,
  // so a field changed elsewhere meanwhile (an approval taking one from the limit) would look edited here and be sent
  // back as it was; and a reward deleted meanwhile mustn't turn this into a new one's form.
  const [base] = useState(reward);
  const [draft, setDraft] = useState<RewardDraft>(() =>
    base === null ? emptyRewardDraft() : rewardDraftOf(base),
  );
  const [error, setError] = useState<RewardDraftError | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  // Minted once, so a save tried again makes one reward.
  const [id] = useState(newUuidv7);
  const edits = useRewardEdits();
  const busy = edits.create.isPending || edits.update.isPending;
  const change = (next: RewardDraft) => {
    setDraft(next);
    setError(recheckedError(error, next, rewardDraftError));
  };

  const save = async () => {
    const wrong = rewardDraftError(draft);
    setError(wrong);
    if (wrong !== null) return;
    setFailure(null);
    try {
      if (base === null) {
        await edits.create.mutateAsync(newRewardBody(draft, id));
      } else {
        const patch = rewardUpdateOf(base, draft);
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
          <RewardForm
            draft={draft}
            onChange={change}
            members={members}
            error={error}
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
          title={t("deleteTitle", { title: (reward ?? base).title })}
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
