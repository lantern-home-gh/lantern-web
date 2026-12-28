// responsive-dialog.tsx: one modal for every screen size (SPEC Section 8.4): a centred Dialog on the display and from
// md up, a bottom Drawer the thumb can swipe away on phones.

// Screens build it from these parts, which render as the matching Dialog or Drawer part.
"use client";

import {
  createContext,
  use,
  type ComponentProps,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { DialogPresenceEnd, useDialogPresence } from "@/components/dialog-presence";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { BOTTOM_SHEET_SAFE_AREA } from "@/lib/safe-area";

/** Which primitive the parts render. */
const ModeContext = createContext<"dialog" | "drawer">("dialog");

/** Where focus goes as the modal opens or closes, as both Base UI popups take it. */
type FocusTarget = ComponentProps<typeof DialogContent>["initialFocus"];

export interface ResponsiveDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly children: ReactNode;
  /** Classes for the card or panel, such as a wider `sm:max-w-lg` for a form. */
  readonly className?: string;
  /**
   * Whether the dialog shows its corner close button (true by default). The drawer has none: it closes with a swipe.
   * False for a modal whose own buttons are the ways out, since the stock button's label isn't translated.
   */
  readonly showCloseButton?: boolean;
  /**
   * Where focus goes as it opens, instead of the default: the dialog's first control that can take it (its panel when
   * opened by touch), or the drawer's panel itself. A ref, a function of how it was opened, or false to leave focus
   * where it is.
   */
  readonly initialFocus?: FocusTarget;
  /**
   * Where focus goes as it closes, instead of the element focused before it opened. A ref, a function of how it was
   * closed, or false to leave focus where it is.
   */
  readonly finalFocus?: FocusTarget;
}

/**
 * Stops an event before anything in the dialog sees it.
 *
 * @param event - The event.
 */
function swallow(event: SyntheticEvent) {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * A closing dialog's handlers: it stays on the page while it animates out, where a second press on Save, or Enter with
 * the focus still inside, would send the form again (#2066). A press on a button in it does nothing by then.
 */
const CLOSING = { onClickCapture: swallow, onSubmitCapture: swallow };

/**
 * The modal. Below md (in the media query's own rem, 768 px, whatever the display's root size) it is a drawer from the
 * bottom; otherwise a dialog. Its content scrolls inside `ResponsiveDialogBody`. One mounted only
 * while it's open goes in a `DialogPresence`, or it vanishes as it closes.
 */
export function ResponsiveDialog({
  open,
  onOpenChange,
  children,
  className,
  showCloseButton,
  initialFocus,
  finalFocus,
}: ResponsiveDialogProps) {
  const wide = useMediaQuery("(min-width: 48rem)");
  const presence = useDialogPresence(open);
  const closing = presence.open ? undefined : CLOSING;
  const content = <DialogPresenceEnd>{children}</DialogPresenceEnd>;
  return (
    <ModeContext value={wide ? "dialog" : "drawer"}>
      {wide ? (
        <Dialog {...presence} onOpenChange={onOpenChange}>
          <DialogContent
            className={cn("max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto]", className)}
            showCloseButton={showCloseButton}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            {...closing}
          >
            {content}
          </DialogContent>
        </Dialog>
      ) : (
        <Drawer {...presence} onOpenChange={onOpenChange} showSwipeHandle>
          <DrawerContent
            // Its last row clear of the home indicator, which the phone app draws under (#1790).
            className={cn(BOTTOM_SHEET_SAFE_AREA, className)}
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            {...closing}
          >
            {content}
          </DrawerContent>
        </Drawer>
      )}
    </ModeContext>
  );
}

/** Title and description area. */
export function ResponsiveDialogHeader(props: ComponentProps<"div">) {
  return use(ModeContext) === "drawer" ? <DrawerHeader {...props} /> : <DialogHeader {...props} />;
}

/** The heading, extra-bold as the design canvas draws a sheet's title. */
export function ResponsiveDialogTitle({ className, ...props }: ComponentProps<typeof DialogTitle>) {
  const mode = use(ModeContext);
  return mode === "drawer" ? (
    <DrawerTitle className={cn("text-base font-extrabold", className)} {...props} />
  ) : (
    <DialogTitle className={cn("text-base font-extrabold", className)} {...props} />
  );
}

/** Text under the heading. */
export function ResponsiveDialogDescription(props: ComponentProps<typeof DialogDescription>) {
  return use(ModeContext) === "drawer" ? (
    <DrawerDescription {...props} />
  ) : (
    <DialogDescription {...props} />
  );
}

/**
 * The scrolling middle: in the drawer it gets the drawer's side padding, which the dialog's card already has.
 *
 * NOTE: scrolling clips on every side, so a full-width field's 3 px focus ring was cut off at the body's edges (#1143).
 * In the dialog, a 4 px padding inside a 4 px negative margin gives the ring room without moving the content. On the
 * right it's 12 px, into the card's own padding, so the scroll bar runs there rather than over the fields, as a Mac's
 * did, which draws its bar on top of what scrolls (#2057).
 */
export function ResponsiveDialogBody({ className, ...props }: ComponentProps<"div">) {
  const mode = use(ModeContext);
  return (
    <div
      className={cn(
        "min-h-0 overflow-y-auto",
        mode === "drawer" ? "px-4 pt-1 pb-2" : "-my-1 -mr-3 -ml-1 py-1 pr-3 pl-1",
        className,
      )}
      {...props}
    />
  );
}

/** Action buttons, side by side. */
export function ResponsiveDialogFooter({ className, ...props }: ComponentProps<"div">) {
  return use(ModeContext) === "drawer" ? (
    <DrawerFooter className={cn("flex-row", className)} {...props} />
  ) : (
    <DialogFooter className={className} {...props} />
  );
}
