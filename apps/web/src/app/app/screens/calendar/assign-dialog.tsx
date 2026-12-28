// assign-dialog.tsx: who an imported event is for. Its title and time belong to the calendar it came from, but the
// members it shows under are Lantern's, and the choice survives every sync.
"use client";

import type { Member, Occurrence } from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { DialogPresence } from "@/components/dialog-presence";
import { MemberPicker } from "@/components/member-picker";
import { FormDialog } from "../family/dialogs";
import { useUpdateEvent } from "./mutations";

export interface AssignMembersDialogProps {
  /** The imported occurrence; its whole series is assigned. `null` keeps the dialog closed. */
  readonly occurrence: Occurrence | null;
  readonly members: readonly Member[];
  readonly onClose: () => void;
}

/** The dialog. */
export function AssignMembersDialog({ occurrence, members, onClose }: AssignMembersDialogProps) {
  return (
    <DialogPresence>
      {occurrence !== null && (
        // Keyed by the event, so reopening it for another one starts from that event's members.
        <AssignForm
          key={occurrence.eventId}
          occurrence={occurrence}
          members={members}
          onClose={onClose}
        />
      )}
    </DialogPresence>
  );
}

/** The form inside, seeded from the occurrence. */
function AssignForm({
  occurrence,
  members,
  onClose,
}: {
  readonly occurrence: Occurrence;
  readonly members: readonly Member[];
  readonly onClose: () => void;
}) {
  const t = useTranslations("app.calendar.detail");
  const [selected, setSelected] = useState<string[]>([...occurrence.memberIds]);
  const update = useUpdateEvent();
  return (
    <FormDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t("assignTitle")}
      description={t("assignDescription", { title: occurrence.title })}
      submitLabel={t("assignSave")}
      validate={() => true}
      onSubmit={async () => {
        // No one chosen means the calendar's usual members again.
        await update.mutateAsync({
          id: occurrence.eventId,
          body: { memberIds: selected.length === 0 ? null : selected },
        });
        onClose();
      }}
    >
      <MemberPicker
        label={t("members")}
        members={members}
        selected={selected}
        onChange={setSelected}
      />
    </FormDialog>
  );
}
