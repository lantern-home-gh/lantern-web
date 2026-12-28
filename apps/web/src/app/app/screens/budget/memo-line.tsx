// memo-line.tsx: a transaction's memo on its own line under its row, edited in place on one's own transactions and
// read only on a share of someone else's.

// #1833. Kept apart from the row, so the row's own button (opening the editor) and the memo's never nest.
"use client";

import type { BudgetEntry } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useBudgetWrites } from "@/lib/offline-writes-budget";
import { MEMO_MAX, memoChange } from "./memo";

/**
 * The memo line (#1833): the memo, muted and at most two lines, under the payee.
 *
 * - **One's own transaction:** the memo is a button, or with none an Add a memo button, opening a labelled field in its
 *   place. Enter or leaving the field saves, Escape cancels, and an empty field clears the memo. The save is the queued
 *   update (`useBudgetWrites`), so it works offline and shows at once through the overlay. The focus comes back to the
 *   button after.
 * - **Anyone else's:** the memo as text, or nothing.
 *
 * @param props - The transaction.
 * @param props.entry - Its id, payee, day, and memo.
 * @param props.editable - Whether the signed-in adult paid it, and so may change it.
 * @param props.className - Where it sits under the row, such as its indent.
 */
export function MemoLine({
  entry,
  editable,
  className,
}: {
  readonly entry: Pick<BudgetEntry, "id" | "payee" | "date" | "note">;
  readonly editable: boolean;
  readonly className?: string;
}) {
  const t = useTranslations("app.budget.memo");
  const locale = useLocale();
  const writes = useBudgetWrites();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  // Set once the field has saved or cancelled, so the blur its removal can cause saves nothing again.
  const doneRef = useRef(false);
  // The field takes the focus as it opens, from the button pressed for it.
  useEffect(() => {
    if (editing) fieldRef.current?.focus();
  }, [editing]);
  const which = {
    payee: entry.payee ?? t("noPayee"),
    date: entry.date.toLocaleString(locale, { day: "numeric", month: "short" }),
  };
  const finish = (save: boolean) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const change = save ? memoChange(entry.note, text) : null;
    if (change !== null) void writes.update(entry.id, change);
    setEditing(false);
    // NOTE: once the button is drawn again in the field's place.
    requestAnimationFrame(() => {
      buttonRef.current?.focus();
    });
  };
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      // The field's own Escape, before a dialog or sheet around it takes it.
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    }
  };

  if (!editable) {
    return entry.note === null || entry.note === "" ? null : (
      <p className={cn("line-clamp-2 text-caption break-words text-text-muted", className)}>
        {entry.note}
      </p>
    );
  }
  if (editing) {
    return (
      <div className={className}>
        <Input
          ref={fieldRef}
          aria-label={t("field", which)}
          value={text}
          maxLength={MEMO_MAX}
          className="h-8"
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={keys}
          onBlur={() => {
            finish(true);
          }}
        />
      </div>
    );
  }
  const open = () => {
    doneRef.current = false;
    setText(entry.note ?? "");
    setEditing(true);
  };
  return (
    <div className={className}>
      {entry.note === null || entry.note === "" ? (
        <button
          ref={buttonRef}
          type="button"
          aria-label={t("addTo", which)}
          className="rounded-sm text-caption text-text-muted underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={open}
        >
          {t("add")}
        </button>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          aria-label={t("change", { ...which, memo: entry.note })}
          className="line-clamp-2 rounded-sm text-left text-caption break-words text-text-muted hover:text-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          onClick={open}
        >
          {entry.note}
        </button>
      )}
    </div>
  );
}
