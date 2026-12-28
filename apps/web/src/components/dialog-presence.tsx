// dialog-presence.tsx: keeps a dialog that a screen mounts only while it's open on the page until its exit animation
// has played.
"use client";

import {
  Fragment,
  createContext,
  isValidElement,
  use,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { dropDialog, holdDialog, type HeldDialog } from "@/lib/held-dialog";

/** What a `DialogPresence` tells the dialog in it. */
interface Presence {
  /** Whether the screen has let go of the dialog, which then closes itself. */
  readonly leaving: boolean;
  /** Takes the dialog off the page; called once its exit has played. */
  readonly onGone: () => void;
}

const PresenceContext = createContext<Presence | null>(null);

/**
 * Lets a dialog mounted only while it's open animate out. A screen mounts an editor for the record being edited and
 * drops it to close it, which gives each record a fresh form, but took the dialog off the page in one frame (#2066).
 * Around it, this keeps the last one given, as it last was, until its exit has played.
 *
 * The dialog has to be a `ResponsiveDialog`, or a `Dialog` given `useDialogPresence`, and open for as long as it's
 * given.
 *
 * @param props - The dialog.
 * @param props.children - The dialog while it's open, and anything empty (`false`, `null`) while it isn't.
 */
export function DialogPresence({ children }: { readonly children: ReactNode }) {
  const given = isValidElement(children) ? children : null;
  const [held, setHeld] = useState<HeldDialog<ReactElement>>({
    dialog: given,
    leaving: false,
    turn: 0,
  });
  // Adjusted while rendering, so the dialog is never off the page for a frame between being let go and leaving.
  const next = holdDialog(held, given);
  if (next !== held) setHeld(next);
  const { leaving } = next;
  const presence = useMemo(
    () => ({
      leaving,
      onGone: () => {
        setHeld(dropDialog);
      },
    }),
    [leaving],
  );
  if (next.dialog === null) return null;
  return (
    <PresenceContext value={presence}>
      <Fragment key={next.turn}>{next.dialog}</Fragment>
    </PresenceContext>
  );
}

/**
 * A dialog's `open`, and what it reports as its animations end, inside a `DialogPresence`.
 *
 * @param open - Whether the dialog's owner has it open.
 * @returns The two props for Base UI's dialog or drawer root. Outside a `DialogPresence`, `open` is as given.
 */
export function useDialogPresence(open: boolean): {
  readonly open: boolean;
  readonly onOpenChangeComplete: (open: boolean) => void;
} {
  const presence = use(PresenceContext);
  return {
    open: open && presence?.leaving !== true,
    onOpenChangeComplete: (opened) => {
      if (!opened) presence?.onGone();
    },
  };
}

/**
 * Ends a `DialogPresence`'s reach at the dialog it's for, so a dialog opened from inside that one keeps to its own.
 *
 * @param props - The dialog's content.
 * @param props.children - The content.
 */
export function DialogPresenceEnd({ children }: { readonly children: ReactNode }) {
  return <PresenceContext value={null}>{children}</PresenceContext>;
}
