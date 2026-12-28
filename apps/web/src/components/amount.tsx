// amount.tsx: an amount with its unit ("400 ml", "2–3 cloves", "½ cup") as one piece that never wraps apart, shown
// beside an ingredient's or an item's name and never run into it.

import { cn } from "@/lib/utils";

export interface AmountProps {
  /** The amount and unit as `useFormatQuantity` writes them; nothing renders for an empty one. */
  readonly text: string;
  /**
   * `column` for a recipe's ingredient lines and cook mode, in extra-bold body text; `pill` for a list's item and the
   * groceries preview, a small muted pill like the due chip beside it.
   */
  readonly variant: "column" | "pill";
  readonly className?: string;
}

/**
 * The amount, in tabular figures and kept on one line.
 *
 * @returns The amount, or nothing without one.
 */
export function Amount({ text, variant, className }: AmountProps) {
  if (text === "") return null;
  return (
    <span
      data-slot="amount"
      className={cn(
        "whitespace-nowrap tabular-nums",
        variant === "column"
          ? "font-extrabold"
          : "shrink-0 rounded-pill bg-surface-muted px-2 py-0.5 text-xs font-semibold text-text",
        className,
      )}
    >
      {text}
    </span>
  );
}
