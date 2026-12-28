// chore-caption.ts: which parts of a chore card's caption describe its check, so the checks of a chore due several
// times a day are told apart by their time, and a done one by who did it.

/** What a chore card's caption shows, as `ChoreCard` takes it. */
export interface CaptionParts {
  readonly done: boolean;
  readonly overdue?: string | null;
  readonly time?: string | null;
  readonly doneBy?: string | null;
}

/** The ids a card gives its caption's parts. */
export interface CaptionIds {
  readonly overdue: string;
  readonly time: string;
  readonly doneBy: string;
}

/**
 * The ids of a card's caption parts, made from one base id (React's `useId`), so each card's are its own.
 *
 * @param base - The card's own id.
 * @returns The overdue chip's, the time's, and who did it's ids.
 */
export function captionIds(base: string): CaptionIds {
  return { overdue: `${base}-overdue`, time: `${base}-time`, doneBy: `${base}-done-by` };
}

/**
 * The check's `aria-describedby`: the parts of the caption that say which occurrence it is. Open, that is the overdue
 * chip ("Overdue · Tue") and the due time ("7:30 AM"), in the order they show; done, who did it and when. The stars are
 * left out, since every occurrence of a chore earns the same. The ids listed are only those of parts the card shows.
 *
 * @param base - The card's own id, as given to {@link captionIds}.
 * @param parts - What the caption shows.
 * @returns The ids, space-separated, or undefined when the caption says nothing that tells occurrences apart.
 */
export function checkDescribedBy(base: string, parts: CaptionParts): string | undefined {
  const ids = captionIds(base);
  const shown = parts.done
    ? [parts.doneBy == null ? null : ids.doneBy]
    : [parts.overdue == null ? null : ids.overdue, parts.time == null ? null : ids.time];
  const listed = shown.filter((id) => id !== null);
  return listed.length === 0 ? undefined : listed.join(" ");
}
