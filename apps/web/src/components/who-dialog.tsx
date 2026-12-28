// who-dialog.tsx: "Who did it?": a dialog of the household's members, one pressed to say who did a chore or a to-do.
"use client";

import type { Member } from "@app/shared";
import { MemberAvatar } from "@/components/member-avatar";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  type ResponsiveDialogProps,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

/**
 * The dialog: a button per member, with their avatar, two to a row; pressing one picks them and closes it. Used for
 * anyone's chore done on a display (CHR-3) and for a to-do's check held to choose who did it (LST-8, #702).
 *
 * @param props - Whether it is open, its title, the members, and what a pick does.
 * @param props.open - Whether it shows.
 * @param props.onOpenChange - Called as it opens or closes.
 * @param props.title - Its title ("Who did it?").
 * @param props.members - Who to offer, in order.
 * @param props.nobody - The label of a last choice for no one, when there is one.
 * @param props.onPick - Called with the member picked, or null for no one.
 * @param props.finalFocus - Where the focus goes as it closes, for a row whose pick moves it (a to-do checked); by
 *   default, back to the control focused when it opened.
 */
export function WhoDialog({
  open,
  onOpenChange,
  title,
  members,
  nobody,
  onPick,
  finalFocus,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly members: readonly Member[];
  readonly nobody?: string;
  readonly onPick: (memberId: string | null) => void;
  readonly finalFocus?: ResponsiveDialogProps["finalFocus"];
}) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      finalFocus={finalFocus}
      className="sm:max-w-md"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        <div className="grid grid-cols-2 gap-2">
          {members.map((member) => (
            <Button
              key={member.id}
              variant="outline"
              className="h-auto justify-start gap-3 py-3"
              onClick={() => {
                onPick(member.id);
              }}
            >
              <MemberAvatar
                name={member.name}
                color={member.color}
                emoji={member.avatarEmoji}
                buddy={member.buddyId ?? null}
                photoUrl={member.avatarUrl}
                size="sm"
                decorative
              />
              {member.name}
            </Button>
          ))}
          {nobody !== undefined && (
            <Button
              variant="outline"
              className="h-auto justify-start py-3"
              onClick={() => {
                onPick(null);
              }}
            >
              {nobody}
            </Button>
          )}
        </div>
      </ResponsiveDialogBody>
    </ResponsiveDialog>
  );
}
