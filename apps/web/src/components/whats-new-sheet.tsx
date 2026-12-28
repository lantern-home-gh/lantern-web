// whats-new-sheet.tsx: What's new after an upgrade: the sheet that opens once on a device, and the list of a release's
// items, which More → What's new shows too.

// The caller words everything and decides when it's open, so these only lay it out.
"use client";

import { useRef } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

/** One release, worded. */
export interface WhatsNewRelease {
  /** The release's version, which keys it. */
  readonly version: string;
  /** Its heading, such as "Lantern 1.0.0-beta.1". */
  readonly heading: string;
  /** What changed, a short sentence each. */
  readonly items: readonly string[];
}

/**
 * A release's items as a bulleted list.
 *
 * @param props - The items.
 * @param props.items - What changed, in order.
 * @returns The list.
 */
export function WhatsNewItems({ items }: { readonly items: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-2 pl-5 text-body">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export interface WhatsNewSheetProps {
  readonly open: boolean;
  /** "What's new". */
  readonly title: string;
  /** The line under the title: Lantern was updated. */
  readonly description: string;
  /** The releases to show, newest first. */
  readonly releases: readonly WhatsNewRelease[];
  /** "Close". */
  readonly closeLabel: string;
  /** Closing it any way: Close, Escape, a press outside, or the drawer's swipe. */
  readonly onClose: () => void;
}

/**
 * The sheet: a `ResponsiveDialog`, a dialog from md up and a drawer on a phone, with each release's heading and items,
 * scrolling between the title and Close. Close is its one button and takes the focus as it opens; there's no corner
 * close button, since its label isn't translated, and Escape, a press outside, and the swipe close it too. The focus
 * goes back where it was once it closes.
 *
 * @param props - Its words, the releases, whether it's open, and what closing does.
 * @param props.open - Whether it shows.
 * @param props.title - The heading, which names the dialog.
 * @param props.description - The line under it, which describes the dialog.
 * @param props.releases - The releases, newest first.
 * @param props.closeLabel - Close's words.
 * @param props.onClose - Called when it closes any way.
 * @returns The sheet.
 */
export function WhatsNewSheet({
  open,
  title,
  description,
  releases,
  closeLabel,
  onClose,
}: WhatsNewSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(nowOpen) => {
        if (!nowOpen) onClose();
      }}
      showCloseButton={false}
      initialFocus={closeRef}
      className="sm:max-w-lg"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        {releases.map((release) => (
          <section key={release.version} className="flex flex-col gap-2">
            <h3 className="text-body font-bold">{release.heading}</h3>
            <WhatsNewItems items={release.items} />
          </section>
        ))}
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button ref={closeRef} type="button" className="flex-1 md:flex-none" onClick={onClose}>
          {closeLabel}
        </Button>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}
