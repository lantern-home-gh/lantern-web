// floating-action-button.tsx: the quick-add button in the bottom-right corner of the display and the phone (SPEC
// Sections 8.3 and 8.11): a rounded square in the household accent, raised on a shadow of its own.
"use client";

import { cn } from "@/lib/utils";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useScrollAway } from "@/lib/scroll-away";
import { FixedLayer } from "@/components/fixed-layer";

export interface FloatingActionButtonProps {
  /** What it does, for screen readers (the button shows only an icon). */
  readonly label: string;
  readonly onClick?: () => void;
  /** The icon. */
  readonly children: ReactNode;
  readonly className?: string;
}

/**
 * A fixed-position accent button, 56 px (84 on the display). Place one per screen, in the bottom-right corner. In the
 * app below lg it steps aside while the screen scrolls down and comes back as it scrolls up (`useScrollAway`), so it
 * covers nothing being read (docs/decisions/1680-fab-scroll.md).
 *
 * @param props - Its label, action, icon, and any classes to add.
 * @param props.label - What it does, for screen readers.
 * @param props.onClick - Called when pressed.
 * @param props.children - The icon.
 * @param props.className - Classes added to its own.
 * Side effects: listens to the app's scrolling (`useScrollAway`); renders in the app's fixed layer (`FixedLayer`).
 */
export function FloatingActionButton({
  label,
  onClick,
  children,
  className,
}: FloatingActionButtonProps) {
  const away = useScrollAway(true);
  // In the app's fixed layer, so a pull to refresh moving the screen leaves it where it is (#1789).
  return (
    <FixedLayer>
      <Button
        size="icon-lg"
        onClick={onClick}
        aria-label={label}
        data-away={away ? "" : undefined}
        className={cn(
          // Above the phone's bottom bar, where the app has one (--app-bottom-bar, globals.css).
          "fixed right-4 bottom-[calc(1rem+var(--app-bottom-bar,0px))] z-40 size-14 rounded-2xl shadow-raised [&_svg]:size-6",
          // Away, it shrinks and fades, out of the way of taps, and comes back for the keyboard's focus, so a keyboard
          // user never focuses a button they can't see. A display has no screen frame, so it never goes.
          "duration-(--motion-base) ease-(--motion-ease) max-lg:data-away:not-focus-visible:pointer-events-none max-lg:data-away:not-focus-visible:scale-75 max-lg:data-away:not-focus-visible:opacity-0",
          className,
        )}
      >
        {children}
      </Button>
    </FixedLayer>
  );
}
