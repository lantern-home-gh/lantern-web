// item-comments.tsx: the comments on a list item or a to-do, a dialog over Lists or To-dos: the thread, the field a
// new one is written in, and, for an admin, turning link previews on from here.
"use client";

import { itemName } from "@app/shared";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CommentComposer } from "@/components/lists/comment-composer";
import { CommentThread } from "@/components/lists/comment-thread";
import { commentCards, commentWhen } from "@/components/lists/comment-view";
import { rowPeople } from "@/components/lists/row-people";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";
import { useDemoMode } from "@/lib/demo-mode";
import { useUpdateHousehold } from "@/lib/household-writes";
import type { Surface } from "@/lib/navigation";
import type { ListCommentView, ListItemView } from "@/lib/offline-lists";
import { useListWrites } from "@/lib/offline-writes-lists";
import { useHousehold, useMe, useMembers } from "@/lib/queries";
import { useNow } from "@/lib/use-now";
import { ConfirmDialog, dialogOf } from "../family/dialogs";

/** How long after a comment is written its links' pages count as being fetched now; the job runs within seconds. */
const FETCHING_MINUTES = 2;

export interface ItemCommentsProps {
  /** The item as it is now, which its comments come and go with. */
  readonly item: ListItemView;
  readonly surface: Surface;
  /** Whether this person may comment: `lists.write` in the app; never on a display, which has no one to name. */
  readonly canComment: boolean;
  /** Whether they may delete anyone's comment (`records.delete`: adults and admins), rather than their own alone. */
  readonly canDeleteAny: boolean;
  /** Where the focus goes as it closes: the item's row, wherever it is by then. */
  readonly focusAfter: () => HTMLElement | null;
  readonly onClose: () => void;
}

/**
 * The dialog, open while mounted (in a `DialogPresence`): over the screen on a desktop, a sheet from the bottom on a
 * phone. It opens at the newest comment and follows the ones that arrive.
 *
 * Side effects: queues a comment's add and delete (LST-7), and turns the household's `linkPreviews` on when an admin
 * asks (PUT /settings, online only).
 */
export function ItemComments({
  item,
  surface,
  canComment,
  canDeleteAny,
  focusAfter,
  onClose,
}: ItemCommentsProps) {
  const t = useTranslations("app.lists.comments");
  const locale = useLocale();
  const me = useMe().data;
  const members = useMembers().data;
  const household = useHousehold().data;
  const demo = useDemoMode();
  const writes = useListWrites();
  const now = useNow(household?.timezone ?? "UTC");
  const [deleting, setDeleting] = useState<ListCommentView | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const comments = item.comments ?? [];
  const selfId = surface === "app" ? (me?.member?.id ?? null) : null;
  const previews = household?.settings.linkPreviews === true;
  const linked = comments.some((comment) => commentCards(comment.text, comment.links).length > 0);
  // Previews open the pages people paste, so an admin turns them on (SPEC Section 9); here is where they'd want them.
  const offered =
    surface === "app" &&
    me?.member?.role === "admin" &&
    household?.settings.linkPreviews === false &&
    linked &&
    !demo;
  // NOTE: on a touch screen a focused field raises the keyboard over the comments, so the thread takes the focus
  // there, and the field raises the keyboard once it's tapped.
  const home = () =>
    window.matchMedia("(pointer: coarse)").matches
      ? threadRef.current
      : (fieldRef.current ?? threadRef.current);

  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      className="sm:max-w-lg"
      initialFocus={() => home() ?? true}
      finalFocus={() => {
        // NOTE: this runs once the exit has played, by when the focus may be in a dialog opened since. It stays there
        // (#2066).
        const focused = document.activeElement;
        const popup = dialogOf(threadRef.current);
        if (popup !== null && focused !== document.body && !popup.contains(focused)) return false;
        return focusAfter() ?? true;
      }}
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="pr-8 wrap-anywhere">
          {t("title", { text: itemName(item) })}
        </ResponsiveDialogTitle>
      </ResponsiveDialogHeader>
      <NewestInView newest={newestKey(comments)}>
        <CommentThread
          ref={threadRef}
          surface={surface}
          comments={comments.map((comment) => ({
            id: comment.id,
            author:
              comment.memberId === null
                ? null
                : (rowPeople([comment.memberId], members)[0] ?? null),
            when: commentWhen(comment.createdAt, {
              today: now.toPlainDate(),
              timeZone: household?.timezone ?? "UTC",
              locale,
              hourCycle: household?.timeFormat === "h24" ? "h24" : "h12",
            }),
            text: comment.text,
            links: comment.links,
            pending: comment.pending === true,
            fetching:
              previews &&
              comment.pending !== true &&
              now.toInstant().since(comment.createdAt).total("minutes") < FETCHING_MINUTES,
            onDelete:
              canComment && (canDeleteAny || (selfId !== null && comment.memberId === selfId))
                ? () => {
                    setDeleting(comment);
                  }
                : undefined,
          }))}
        />
      </NewestInView>
      {canComment && (
        <ResponsiveDialogFooter className="flex-col gap-3 sm:flex-col">
          {offered && <TurnPreviewsOn />}
          <CommentComposer
            ref={fieldRef}
            onSend={(text) => {
              // A comment the server refuses is reported by the queue's own notices (offline-notices.tsx).
              writes.addComment(item, selfId, text).catch(() => undefined);
            }}
          />
        </ResponsiveDialogFooter>
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t("deleteTitle")}
        description={t("deleteDescription")}
        confirmLabel={t("deleteConfirm")}
        onConfirm={() => {
          // Queued, so it's gone from the thread at once and nothing here waits for the server.
          if (deleting !== null) writes.deleteComment(item, deleting).catch(() => undefined);
          return Promise.resolve();
        }}
        // The comment's own button goes with it.
        focusAfterConfirm={home}
      />
    </ResponsiveDialog>
  );
}

/**
 * What the newest comment looks like now: another comment, or its link's preview arriving, changes it.
 *
 * @param comments - The thread.
 * @returns A key, empty for no comments.
 */
function newestKey(comments: readonly ListCommentView[]): string {
  const last = comments.at(-1);
  if (last === undefined) return "";
  return [last.id, ...(last.links ?? []).map((link) => link.status)].join(" ");
}

/**
 * The dialog's scrolling middle, kept at its foot: the newest comment is in view as the dialog opens, and again each
 * time `newest` changes.
 */
function NewestInView({
  newest,
  children,
}: {
  readonly newest: string;
  readonly children: ReactNode;
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // In the next frame, once the dialog's popup has its size.
    const frame = requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (body !== null) body.scrollTop = body.scrollHeight;
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [newest]);
  return <ResponsiveDialogBody ref={bodyRef}>{children}</ResponsiveDialogBody>;
}

/** An admin's offer to turn link previews on, where a link without one is. It goes once the setting is on. */
function TurnPreviewsOn() {
  const t = useTranslations("app.lists.comments");
  const household = useHousehold().data;
  const update = useUpdateHousehold();
  if (household === undefined) return null;
  return (
    <div className="flex flex-col items-start gap-2 rounded-card bg-surface-muted p-3">
      <p className="text-sm">{t("previewsOff")}</p>
      <Button
        size="sm"
        variant="outline"
        disabled={update.isPending}
        onClick={() => {
          update.mutate({
            ...household,
            settings: { ...household.settings, linkPreviews: true },
          });
        }}
      >
        {t("previewsOn")}
      </Button>
      {update.isError && (
        <p role="alert" className="text-xs text-member-coral-ink">
          {t("previewsFailed")}
        </p>
      )}
    </div>
  );
}
