// comment-thread.tsx: the comments on a list item, oldest first: who wrote each and when, what they wrote in a bubble,
// and its links as cards.
"use client";

import { commentParts, type LinkPreview } from "@app/shared";
import { Trash2Icon, UserRoundIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Ref } from "react";
import { IconButton } from "@/components/icon-button";
import { MemberAvatar } from "@/components/member-avatar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import type { Surface } from "@/lib/navigation";
import { cn, pendingOutline } from "@/lib/utils";
import { commentCards, onlyCards, shortAddress } from "./comment-view";
import { LinkPreviewCard } from "./link-preview-card";
import type { RowPerson } from "./row-people";

/** A comment as the thread shows it. */
export interface ThreadComment {
  readonly id: string;
  /** Who wrote it; null for someone whose member is gone. */
  readonly author: RowPerson | null;
  /** When, in words. */
  readonly when: string;
  readonly text: string;
  readonly links?: readonly LinkPreview[] | undefined;
  /** Waiting for the server (LST-7), outlined as other queued changes are. */
  readonly pending?: boolean;
  /** Whether a waiting link's page is being fetched now, so its card pulses. */
  readonly fetching?: boolean;
  /** Deletes it; absent for a comment this person can't delete. */
  readonly onDelete?: (() => void) | undefined;
}

export interface CommentThreadProps {
  readonly comments: readonly ThreadComment[];
  readonly surface: Surface;
  /** The thread itself, which can take the focus from script. */
  readonly ref?: Ref<HTMLDivElement>;
}

/**
 * The thread, a `log`, so a screen reader says a comment that arrives while it's open. A comment that is only links
 * shows their cards alone, since its text would repeat their addresses. In the app a link in the text opens in a new
 * tab; a display shows the address as text and each card with a code to scan.
 */
export function CommentThread({ comments, surface, ref }: CommentThreadProps) {
  const t = useTranslations("app.lists.comments");
  return (
    <div
      ref={ref}
      role="log"
      aria-label={t("thread")}
      tabIndex={-1}
      className="rounded-md outline-none"
    >
      {comments.length === 0 ? (
        <p className="py-4 text-sm text-text-muted">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {comments.map((comment) => (
            <CommentRow key={comment.id} comment={comment} surface={surface} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** One comment. */
function CommentRow({
  comment,
  surface,
}: {
  readonly comment: ThreadComment;
  readonly surface: Surface;
}) {
  const t = useTranslations("app.lists.comments");
  const { author, onDelete } = comment;
  const name = author?.name ?? t("someone");
  const cards = commentCards(comment.text, comment.links);
  return (
    <li
      data-pending={comment.pending === true ? "" : undefined}
      className={cn("flex gap-2.5 rounded-card", pendingOutline(comment.pending === true))}
    >
      {author === null ? (
        <Avatar aria-hidden>
          <AvatarFallback>
            <UserRoundIcon className="size-4" />
          </AvatarFallback>
        </Avatar>
      ) : (
        <MemberAvatar
          decorative
          name={author.name}
          color={author.color}
          emoji={author.emoji}
          photoUrl={author.photoUrl}
          buddy={author.buddy}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
        <p className="flex min-h-8 w-full items-center gap-2 text-sm">
          <span className="truncate font-semibold">{name}</span>
          <span className="shrink-0 text-xs text-text-muted tabular-nums">{comment.when}</span>
          {onDelete !== undefined && (
            <IconButton
              size="sm"
              label={t("delete", { name, when: comment.when })}
              onClick={onDelete}
              className="ml-auto text-text-muted"
            >
              <Trash2Icon />
            </IconButton>
          )}
        </p>
        {!onlyCards(comment.text, cards) && (
          <p className="max-w-full rounded-card bg-surface-muted px-3 py-2 text-sm whitespace-pre-wrap wrap-anywhere">
            {commentParts(comment.text).map((part, index) => {
              if (part.kind === "text") return part.text;
              if (surface === "display") return shortAddress(part.url);
              return (
                <a
                  // The parts of a comment never change, so their places name them.
                  // eslint-disable-next-line @eslint-react/no-array-index-key
                  key={index}
                  href={part.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium underline underline-offset-2"
                >
                  {shortAddress(part.url)}
                </a>
              );
            })}
          </p>
        )}
        {cards.map((link) => (
          <LinkPreviewCard
            key={link.url}
            link={link}
            surface={surface}
            loading={link.status === "waiting" && comment.fetching === true}
          />
        ))}
      </div>
    </li>
  );
}
