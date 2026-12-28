// comment-composer.tsx: the field a comment is written in, under the thread, as a messaging app's is: Enter or the
// button sends it, and Shift and Enter starts a new line.
"use client";

import { MAX_COMMENT_TEXT } from "@app/shared";
import { SendHorizontalIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, type Ref } from "react";
import { IconButton } from "@/components/icon-button";
import { Textarea } from "@/components/ui/textarea";

export interface CommentComposerProps {
  /** Sends a comment, trimmed and never empty. */
  readonly onSend: (text: string) => void;
  /** The field, for the dialog's first focus. */
  readonly ref?: Ref<HTMLTextAreaElement>;
}

/**
 * The composer. The field grows with what's typed up to a few lines, keeps the focus after sending, so another comment
 * can follow, and with nothing typed sends nothing.
 */
export function CommentComposer({ onSend, ref }: CommentComposerProps) {
  const t = useTranslations("app.lists.comments");
  const [text, setText] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={formRef}
      className="flex w-full items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const written = text.trim();
        if (written === "") return;
        onSend(written);
        setText("");
        // The button takes the focus when it's pressed; the next comment goes into the field.
        event.currentTarget.querySelector("textarea")?.focus();
      }}
    >
      <Textarea
        ref={ref}
        rows={1}
        aria-label={t("field")}
        placeholder={t("placeholder")}
        value={text}
        maxLength={MAX_COMMENT_TEXT}
        enterKeyHint="send"
        className="max-h-40 min-h-9 py-2"
        onChange={(event) => {
          setText(event.target.value);
        }}
        onKeyDown={(event) => {
          // Enter while an input method composes picks its word, and with Shift starts a new line.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          formRef.current?.requestSubmit();
        }}
      />
      <IconButton type="submit" variant="default" label={t("send")}>
        <SendHorizontalIcon />
      </IconButton>
    </form>
  );
}
