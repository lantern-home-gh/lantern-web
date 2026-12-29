// reports-notice.tsx: the one-time notice an admin of a household set up before usage and error reports sees until
// they answer: what a report carries and never carries, and Send reports or Don't send.

// TEL-1 (#1872, SPEC Section 6.21). Nothing is sent before an answer, so the notice stays at the top of every screen
// until one is given; it never blocks the screen under it.
"use client";

import { Button } from "@/components/ui/button";
import { usePressed } from "@/lib/use-pressed";
import { ReportsChoice, type ReportsWords } from "./reports-choice";

/** The notice's words, beside the choice's. */
export interface ReportsNoticeWords extends ReportsWords {
  readonly title: string;
  readonly lead: string;
  readonly send: string;
  readonly dontSend: string;
  readonly failed: string;
}

/**
 * The notice.
 *
 * @param props - The notice.
 * @param props.words - Its words.
 * @param props.onAnswer - Takes the answer: send reports, or not.
 * @param props.pending - True while the answer is being saved, which holds the buttons, the one pressed spinning.
 * @param props.failed - True when the last answer wasn't saved, which says so.
 */
export function ReportsNotice({
  words,
  onAnswer,
  pending = false,
  failed = false,
}: {
  readonly words: ReportsNoticeWords;
  readonly onAnswer: (on: boolean) => void;
  readonly pending?: boolean;
  readonly failed?: boolean;
}) {
  const press = usePressed(pending);
  return (
    <section
      aria-labelledby="reports-notice-title"
      className="mb-4 flex flex-col gap-4 rounded-card border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="reports-notice-title" className="text-title">
          {words.title}
        </h2>
        <p className="text-body text-text-muted">{words.lead}</p>
      </div>
      <ReportsChoice words={words} mode="info" on />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          {...press("send", () => {
            onAnswer(true);
          })}
        >
          {words.send}
        </Button>
        <Button
          type="button"
          variant="outline"
          {...press("dontSend", () => {
            onAnswer(false);
          })}
        >
          {words.dontSend}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="text-caption text-member-coral-ink">
          {words.failed}
        </p>
      )}
    </section>
  );
}
