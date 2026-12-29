// import-correction-dialog.tsx: asks, after someone corrected a recipe imported from a link, whether to send Lantern
// Home their changes: what Lantern read beside what they saved, a note, and Send or Not now.

// FB-5. The editor decides when to ask and sends the report (screens/meals/recipes/import-correction-ask.tsx); this
// draws it from its props.
"use client";

import { IMPORT_REPORT_LIMITS, type ImportedText } from "@app/shared";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { FocusableButton } from "@/components/focusable-button";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface ImportCorrectionDialogProps {
  readonly open: boolean;
  /** Called with false by Not now, Escape, a press outside, or a swipe: the question is over either way. */
  readonly onOpenChange: (open: boolean) => void;
  /** What Lantern read from the link. */
  readonly read: ImportedText;
  /** What the person saved. */
  readonly saved: ImportedText;
  readonly note: string;
  readonly onNoteChange: (note: string) => void;
  readonly onSend: () => void;
  readonly sending: boolean;
  readonly offline: boolean;
  /** Why the last Send failed, in words; null when it hasn't. */
  readonly failure: string | null;
}

/**
 * One side of the comparison: a heading, then the title, ingredients, and steps.
 *
 * @param props - The side's heading and text.
 * @param props.heading - What it is: what was read, or what was saved.
 * @param props.text - Its title and lines.
 * @returns The column.
 */
function Side({ heading, text }: { readonly heading: string; readonly text: ImportedText }) {
  const t = useTranslations("app.recipes.importCorrection");
  const list = (lines: readonly string[]) =>
    lines.length === 0 ? (
      <p className="text-text-muted">{t("none")}</p>
    ) : (
      <ul className="list-disc pl-5">
        {lines.map((line, index) => (
          // Lines can repeat ("Salt"); their place keeps each its own.
          // eslint-disable-next-line @eslint-react/no-array-index-key -- a list shown once, never reordered
          <li key={index} className="break-words">
            {line}
          </li>
        ))}
      </ul>
    );
  return (
    <section className="flex min-w-0 flex-1 flex-col gap-2 rounded-card bg-surface-muted p-3 text-body">
      <h3 className="font-semibold">{heading}</h3>
      <div>
        <h4 className="text-caption text-text-muted">{t("title")}</h4>
        <p className="break-words">{text.title ?? t("none")}</p>
      </div>
      <div>
        <h4 className="text-caption text-text-muted">{t("ingredients")}</h4>
        {list(text.ingredientLines)}
      </div>
      <div>
        <h4 className="text-caption text-text-muted">{t("steps")}</h4>
        {list(text.steps)}
      </div>
    </section>
  );
}

/**
 * The dialog. Send keeps the focus while it sends (a `FocusableButton`), and every way out ends the question.
 *
 * @param props - Whether it's open, both versions, the note, Send, and the send's state.
 * @param props.open - Whether it's open.
 * @param props.onOpenChange - Called with false as it closes, however it's closed.
 * @param props.read - What Lantern read.
 * @param props.saved - What the person saved.
 * @param props.note - The note typed.
 * @param props.onNoteChange - Called as the note is typed.
 * @param props.onSend - Send changes.
 * @param props.sending - Whether the report is on its way.
 * @param props.offline - Whether the device is offline, which keeps Send from being pressed.
 * @param props.failure - Why the last Send failed, or null.
 * @returns The dialog.
 */
export function ImportCorrectionDialog({
  open,
  onOpenChange,
  read,
  saved,
  note,
  onNoteChange,
  onSend,
  sending,
  offline,
  failure,
}: ImportCorrectionDialogProps) {
  const t = useTranslations("app.recipes.importCorrection");
  const id = useId();
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-3xl"
      showCloseButton={false}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{t("heading")}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{t("description")}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row">
          <Side heading={t("read")} text={read} />
          <Side heading={t("saved")} text={saved} />
        </div>
        <p className="text-body">{t("whatSent")}</p>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-note`} className="text-sm font-semibold">
            {t("note")}
          </label>
          <Textarea
            id={`${id}-note`}
            value={note}
            maxLength={IMPORT_REPORT_LIMITS.note}
            aria-describedby={`${id}-note-hint`}
            onChange={(event) => {
              onNoteChange(event.target.value);
            }}
          />
          <p id={`${id}-note-hint`} className="text-caption text-text-muted">
            {t("noteHint", { limit: IMPORT_REPORT_LIMITS.note })}
          </p>
        </div>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {failure}
          </p>
        )}
        {offline && (
          <p role="status" className="text-body text-text-muted">
            {t("offline")}
          </p>
        )}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button
          variant="outline"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t("notNow")}
        </Button>
        <FocusableButton pending={sending} disabled={offline} onClick={onSend}>
          {sending ? t("sending") : t("send")}
        </FocusableButton>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}
