// safe-area.ts: the classes that keep what's drawn over the whole screen clear of a phone's status bar, notch or
// Dynamic Island, rounded corners, and home indicator, where the phone app draws edge to edge (viewport-fit=cover).

/**
 * A full-screen dialog's padding, each side at least its inset: the top the padding plus the status bar's inset, as
 * the shell's top bar adds it (`pt-[env(safe-area-inset-top)]` under its own height), so the controls sit a little
 * below the status bar; the bottom, left, and right the larger of the padding and their inset, as the screen's foot
 * and the sidebar take theirs, so the home indicator and a landscape phone's sides clear the content. A browser has no
 * insets, so it keeps the plain padding. NOTE: written out in full, so Tailwind finds each class in the source.
 */
const PADDING = {
  4: "p-4 pt-[calc(1rem+env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]",
  5: "p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))]",
} as const;

/**
 * The classes of a dialog drawn over the whole screen, such as the photo viewer, cook mode, and routine mode: the
 * viewport's size from its corner, square, on the page's colours, padded clear of the safe areas (#1790).
 *
 * @param padding - The padding on a screen without insets: 4 (1rem) or 5 (1.25rem).
 * @returns The classes, for `DialogContent`'s `className`, with the dialog's own gap and any others added after.
 */
export function fullScreenDialogClass(padding: keyof typeof PADDING): string {
  return `top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col rounded-none bg-bg text-text sm:max-w-none ${PADDING[padding]}`;
}

/** A bottom sheet's room for the home indicator, under its last row (the phone's form of a `ResponsiveDialog`). */
export const BOTTOM_SHEET_SAFE_AREA = "pb-[env(safe-area-inset-bottom)]";
