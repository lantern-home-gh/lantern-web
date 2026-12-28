// recipe-notes.tsx: a recipe's notes on its page, edited in place: Edit turns them into a text area with Save and
// Cancel, and a recipe without notes offers Add notes to those who may change it.
"use client";

import { useTranslations } from "next-intl";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { FocusableButton } from "@/components/focusable-button";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface RecipeNotesProps {
  readonly notes: string | null;
  /** Whether the notes can be edited here at all (on a display, after a PIN). */
  readonly canWrite: boolean;
  /** Runs an edit through the page's guard: at once, or after a display's PIN. */
  readonly guard: (action: () => void) => void;
  /** Saves the notes, null for none; a rejection keeps the editor open with a failure line. */
  readonly onSave: (notes: string | null) => Promise<void>;
}

/**
 * The notes card, or its editor while editing. Closing the editor, saved or cancelled, gives the focus back to the
 * notes' button: Edit, or Add notes once they're cleared.
 *
 * Side effects: none of its own; `onSave` writes. Moves the focus as the editor closes.
 */
export function RecipeNotes({ notes, canWrite, guard, onSave }: RecipeNotesProps) {
  const t = useTranslations("app.recipes");
  const fieldId = useId();
  // The text being edited; null while not editing.
  const [draft, setDraft] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  // The notes' button, Edit or Add notes, whichever shows, which takes the focus back as the editor closes: the form
  // that had it leaves, which would drop it on the page (#1396).
  const buttonRef = useRef<HTMLButtonElement>(null);
  // The notes the closed editor left, set as it closes until the card shows them. A save's answer can reach this card a
  // render after the editor closes, swapping Add notes for Edit (or back), so the focus follows to the new button.
  const closedOnRef = useRef<{ readonly notes: string | null } | null>(null);
  useLayoutEffect(() => {
    const closedOn = closedOnRef.current;
    const button = buttonRef.current;
    if (draft !== null || closedOn === null || button === null) return;
    // The button shown is the one that stays once the card shows notes as the editor left them, or none as it did.
    if ((closedOn.notes === null) === (notes === null)) closedOnRef.current = null;
    // Only from the page, so a person who has moved on keeps their place.
    const active = button.ownerDocument.activeElement;
    if (active === null || active === button.ownerDocument.body) button.focus();
  }, [draft, notes]);
  const close = (left: string | null) => {
    closedOnRef.current = { notes: left };
    setDraft(null);
  };
  const edit = () => {
    guard(() => {
      closedOnRef.current = null;
      setDraft(notes ?? "");
      setFailed(false);
    });
  };
  const save = async (text: string) => {
    setPending(true);
    setFailed(false);
    const saved = text.trim() === "" ? null : text.trim();
    try {
      await onSave(saved);
      close(saved);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  };

  if (draft !== null) {
    return (
      <form
        className="mt-2 flex flex-col gap-2 rounded-card bg-surface-muted px-4 py-3.5"
        onSubmit={(event) => {
          event.preventDefault();
          void save(draft);
        }}
      >
        <label
          htmlFor={fieldId}
          className="text-caption font-extrabold tracking-wide text-text-muted uppercase"
        >
          {t("notes")}
        </label>
        <Textarea
          id={fieldId}
          value={draft}
          maxLength={5000}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        {failed && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t("notesEditor.failed")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {/* Keeps the focus while it saves, so a failed save leaves the person on it. */}
          <FocusableButton type="submit" disabled={pending}>
            {t("notesEditor.save")}
          </FocusableButton>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              close(notes);
            }}
          >
            {t("notesEditor.cancel")}
          </Button>
        </div>
      </form>
    );
  }
  if (notes === null) {
    return canWrite ? (
      <Button ref={buttonRef} variant="outline" className="mt-2 self-start" onClick={edit}>
        {t("notesEditor.add")}
      </Button>
    ) : null;
  }
  return (
    <div className="mt-2 flex flex-col gap-1 rounded-card bg-surface-muted px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-caption font-extrabold tracking-wide text-text-muted uppercase">
          {t("notes")}
        </h3>
        {canWrite && (
          <Button ref={buttonRef} variant="ghost" size="sm" onClick={edit}>
            {t("notesEditor.edit")}
          </Button>
        )}
      </div>
      <p className="text-body whitespace-pre-line">{notes}</p>
    </div>
  );
}
