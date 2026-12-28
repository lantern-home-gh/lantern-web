// scope-dialog.tsx: the question a change to a repeating event asks: this event, this and the following ones, or all of
// them; with a warning when the choice would clear changes made to single events.

// An edit offers only the choices that can take it, each with a note on what it leaves out (see `editScopes`).

"use client";

import type { EventScope } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { FormDialog } from "../family/dialogs";
import type { ScopeNote } from "./scope-choices";

/** Every scope, in the dialog's order. */
const ALL_SCOPES: readonly EventScope[] = ["this", "following", "all"];

export interface ScopeDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Saving an edit, or deleting. */
  readonly mode: "edit" | "delete";
  /** The choices that would clear the series' exceptions (an edit that changes the time or the rule), to warn about. */
  readonly warn: readonly EventScope[];
  /** The scopes offered, in order (see `editScopes`); every one by default. */
  readonly choices?: readonly EventScope[];
  /** A note under each choice that needs one, saying what it leaves out of the change. */
  readonly notes?: Readonly<Partial<Record<EventScope, ScopeNote>>>;
  readonly onChoose: (scope: EventScope) => Promise<void>;
  /** Where the focus goes once a choice has gone through, for a delete that takes away the event that opened it. */
  readonly focusAfterChoose?: () => HTMLElement | null;
}

/**
 * The scope question, as shadcn's choice cards: a radio group whose labels are the whole rows, each with its note.
 * Every opening starts on the first choice, "This event only" unless it's left out.
 */
export function ScopeDialog({
  open,
  onOpenChange,
  mode,
  warn,
  choices = ALL_SCOPES,
  notes = {},
  onChoose,
  focusAfterChoose,
}: ScopeDialogProps) {
  const t = useTranslations("app.calendar.scope");
  const first = choices[0] ?? "all";
  const [scope, setScope] = useState<EventScope>(first);
  // The calendar keeps one delete dialog mounted for every series, and only the dialog's content unmounts on closing,
  // so the choice is reset as it opens: a remembered "All events" would otherwise delete the whole of the next series
  // someone deletes from. Set during render, as React suggests for state that follows a prop.
  const [shownOpen, setShownOpen] = useState(open);
  if (open !== shownOpen) {
    setShownOpen(open);
    if (open) setScope(first);
  }
  // The choices are worked out as the dialog opens and the form behind it can't change meanwhile, but a choice that
  // isn't offered is never saved at.
  const chosen = choices.includes(scope) ? scope : first;
  const id = useId();
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(`${mode}Title`)}
      description={t(`${mode}Description`)}
      submitLabel={t(mode === "edit" ? "save" : "delete")}
      validate={() => true}
      onSubmit={() => onChoose(chosen)}
      focusAfterSubmit={focusAfterChoose}
    >
      <RadioGroup
        value={chosen}
        onValueChange={(value: EventScope) => {
          setScope(value);
        }}
        aria-label={t(`${mode}Description`)}
      >
        {choices.map((choice) => {
          const note = notes[choice];
          return (
            <FieldLabel key={choice} htmlFor={`${id}-${choice}`} data-slot="touch">
              <Field orientation="horizontal">
                {/* Named by its title alone, with the note as its description, though the whole card is its label. */}
                <RadioGroupItem
                  value={choice}
                  id={`${id}-${choice}`}
                  aria-labelledby={`${id}-${choice}-title`}
                  aria-describedby={note === undefined ? undefined : `${id}-${choice}-note`}
                />
                <FieldContent>
                  <FieldTitle id={`${id}-${choice}-title`}>{t(choice)}</FieldTitle>
                  {note !== undefined && (
                    <FieldDescription id={`${id}-${choice}-note`}>
                      {t(`notes.${note}`)}
                    </FieldDescription>
                  )}
                </FieldContent>
              </Field>
            </FieldLabel>
          );
        })}
      </RadioGroup>
      {warn.includes(chosen) && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("warning")}
        </p>
      )}
    </FormDialog>
  );
}
