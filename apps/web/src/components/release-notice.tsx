// release-notice.tsx: the admins' notice that a newer Lantern release is out: a button in the app's top bar, and the
// sheet it opens with the release's notes, its page, and how to update. Lantern never updates itself.

// The caller words and formats everything, so these only lay it out.
"use client";

import { DownloadIcon } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

export interface ReleaseNoticeProps {
  /** Such as "Lantern 1.1.0 is available". */
  readonly text: string;
  /** Opens the sheet. */
  readonly onOpen: () => void;
}

/** The top bar's button: a small outline button, as the storage warning is. */
export function ReleaseNotice({ text, onOpen }: ReleaseNoticeProps) {
  return (
    <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onOpen}>
      <DownloadIcon aria-hidden />
      {text}
    </Button>
  );
}

export interface ReleaseSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Such as "Lantern 1.1.0". */
  readonly title: string;
  /** The running version, and when the release came out. */
  readonly description: string;
  readonly notesTitle: string;
  /** The release's notes as written, shown as text: Markdown stays as typed, and no HTML is ever rendered. */
  readonly notes: string;
  /** The link to the release's page on the Gitea instance, with its label. */
  readonly page: { readonly label: string; readonly url: string } | null;
  readonly howTitle: string;
  /** What to do before the command, such as setting the new version in `.env`. */
  readonly howText: string;
  /** The command an admin runs on the server. */
  readonly command: string;
  /** Hides the notice until a newer release, with its label. */
  readonly hideLabel: string;
  readonly onHide: () => void;
  readonly closeLabel: string;
}

/** The sheet: a centred card on wide screens, a drawer on phones. */
export function ReleaseSheet({
  open,
  onOpenChange,
  title,
  description,
  notesTitle,
  notes,
  page,
  howTitle,
  howText,
  command,
  hideLabel,
  onHide,
  closeLabel,
}: ReleaseSheetProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} className="sm:max-w-lg">
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <section className="flex flex-col gap-2">
          <h3 className="text-body font-bold">{notesTitle}</h3>
          {/* Text, never HTML: the notes come from another server (docs/decisions/890-update-check.md). */}
          <div className="max-h-64 overflow-y-auto rounded-card bg-surface-muted p-3 text-caption break-words whitespace-pre-wrap">
            {notes}
          </div>
          {page !== null && (
            <a
              href={page.url}
              target="_blank"
              rel="noopener noreferrer"
              className="self-start text-body font-semibold text-primary underline-offset-4 hover:underline"
            >
              {page.label}
            </a>
          )}
        </section>
        <section className="flex flex-col gap-2">
          <h3 className="text-body font-bold">{howTitle}</h3>
          <p className="text-body text-text-muted">{howText}</p>
          <code className="rounded-card bg-surface-muted p-3 text-caption break-all">
            {command}
          </code>
        </section>
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button type="button" variant="outline" onClick={onHide}>
          {hideLabel}
        </Button>
        <Button
          type="button"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {closeLabel}
        </Button>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}
