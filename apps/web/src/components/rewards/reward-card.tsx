// reward-card.tsx: a reward as the Rewards screen shows it (SPEC Section 8.6): its emoji or picture, title, and star
// cost, with Request, held back with "N more stars" while it can't be afforded.

"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { FocusableButton } from "@/components/focusable-button";
import { LoadingImage } from "@/components/loading-image";
import { cn } from "@/lib/utils";
import { useMediaSrc } from "@/lib/media-src";
import type { RewardCardState } from "./reward-state";

export interface RewardCardProps {
  readonly title: string;
  readonly emoji: string | null;
  /** The picture's thumbnail, shown over the emoji. */
  readonly photoUrl: string | null;
  readonly cost: number;
  /** Where it stands for the column's member (`rewardCardState`). */
  readonly state: RewardCardState;
  /** A request is being sent, so the button waits. */
  readonly busy?: boolean;
  /** Asks for it; none hides the button, as for someone who can't ask for this member. */
  readonly onRequest?: () => void;
  /** More controls after Request, such as the editor's menu or Save for this. */
  readonly actions?: ReactNode;
  readonly className?: string;
}

/**
 * The card: an article named by the reward's title. Request stays focusable while it can't be pressed, as it waits,
 * once asked for, or out of reach, so pressing it keeps the focus on it rather than dropping it on the page.
 *
 * @param props - The reward, its state, and the actions.
 * @param props.title - The reward's title.
 * @param props.emoji - Its emoji, if any.
 * @param props.photoUrl - Its picture's thumbnail, if any.
 * @param props.cost - Its cost in points.
 * @param props.state - Where it stands for the member.
 * @param props.busy - Whether a request is under way.
 * @param props.onRequest - Asks for it.
 * @param props.actions - More controls.
 * @param props.className - Extra classes for the card.
 */
export function RewardCard({
  title,
  emoji,
  photoUrl,
  cost,
  state,
  busy = false,
  onRequest,
  actions,
  className,
}: RewardCardProps) {
  const media = useMediaSrc();
  const t = useTranslations("rewards.card");
  const muted = state.kind === "soldOut" || state.kind === "unavailable";
  return (
    <article
      aria-label={title}
      className={cn(
        "flex flex-col gap-3 rounded-card border border-border bg-surface p-4",
        className,
      )}
    >
      {/* Sold out or out of reach fades the emoji or picture only: faded text would fall below contrast, so the title
          is muted with its token, as a done chore's is. */}
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-surface-muted text-3xl",
            muted && "opacity-60",
          )}
        >
          {photoUrl === null ? (
            <span aria-hidden>{emoji ?? "🎁"}</span>
          ) : (
            <LoadingImage
              src={media(photoUrl)}
              alt=""
              width={480}
              height={360}
              className="size-full object-cover"
            />
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={cn("text-body font-bold", muted && "text-text-muted")}>{title}</span>
          <span className="self-start rounded-pill bg-member-sunflower-fill px-2 text-caption font-extrabold text-member-sunflower-ink">
            {t("cost", { count: cost })}
          </span>
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {onRequest !== undefined && (
          <FocusableButton
            size="sm"
            pending={busy}
            disabled={state.kind !== "available"}
            onClick={onRequest}
          >
            {t("request")}
          </FocusableButton>
        )}
        <span className="text-caption font-semibold text-text-muted">{hint(state, t)}</span>
        {actions}
      </div>
    </article>
  );
}

/**
 * The line beside Request, in words.
 *
 * @param state - Where the reward stands.
 * @param t - The card's words.
 * @returns The hint, or nothing for a reward they can ask for.
 */
function hint(
  state: RewardCardState,
  t: ReturnType<typeof useTranslations<"rewards.card">>,
): string | null {
  switch (state.kind) {
    case "available":
      return null;
    case "short":
      return t("short", { count: state.short });
    case "requested":
      return t("requested");
    case "soldOut":
      return t("soldOut");
    case "unavailable":
      return t("unavailable");
  }
}
