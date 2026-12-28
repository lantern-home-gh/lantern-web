// onboarding-welcome.tsx: the welcome a person sees once, on their home screen: what Lantern is, whose it is, where
// everything lives, and the way on, or Skip.

// The caller words everything and decides when it's open, so this only lays it out.
"use client";

import { useRef, type ComponentProps } from "react";
import { LanternMark } from "@/components/lantern-mark";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

/** Skip, and the line under the buttons saying what it hides. Left out, the welcome has its one button. */
export interface OnboardingWelcomeSkip {
  /** "Skip". */
  readonly label: string;
  /** Muted, under the buttons: Skip hides the first steps too, and where they come back from. */
  readonly later: string;
  readonly onSkip: () => void;
}

export interface OnboardingWelcomeProps {
  readonly open: boolean;
  /** "Welcome to Lantern, Jo". */
  readonly title: string;
  /** What Lantern is, and whose: the dialog's description. */
  readonly body: string;
  /** Where everything lives. */
  readonly where: string;
  /** What Home now offers; none for a welcome without first steps. */
  readonly next?: string;
  /** The primary button's words: "Get started". */
  readonly primary: string;
  readonly onPrimary: () => void;
  /** Escape, a press outside, or a swipe down: closing it without either button. */
  readonly onDismiss: () => void;
  readonly skip?: OnboardingWelcomeSkip;
  /** Where the focus goes once it has closed (see `ResponsiveDialog`); the caller knows what took its place. */
  readonly finalFocus?: ComponentProps<typeof ResponsiveDialog>["finalFocus"];
}

/**
 * The welcome (SET-6): a `ResponsiveDialog`, a dialog from md up and a drawer on a phone, with the mark on its glow,
 * the title, the body, where everything is, and what's next, then Skip and the primary button, which takes the focus
 * as it opens. No corner close button: its label isn't translated, and Escape, a press outside, and the drawer's swipe
 * already close it.
 *
 * @param props - Its words, whether it's open, and what each way out does.
 * @param props.open - Whether it shows.
 * @param props.title - The heading, which names the dialog.
 * @param props.body - The first paragraph, which describes the dialog.
 * @param props.where - Where everything lives.
 * @param props.next - What Home now offers, if anything.
 * @param props.primary - The primary button's words.
 * @param props.onPrimary - The primary button's press.
 * @param props.onDismiss - Closing it any other way than its buttons.
 * @param props.skip - Skip, its press, and the line under the buttons; left out for one button only.
 * @param props.finalFocus - Where the focus goes once it has closed.
 * @returns The dialog.
 */
export function OnboardingWelcome({
  open,
  title,
  body,
  where,
  next,
  primary,
  onPrimary,
  onDismiss,
  skip,
  finalFocus,
}: OnboardingWelcomeProps) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(nowOpen) => {
        if (!nowOpen) onDismiss();
      }}
      showCloseButton={false}
      initialFocus={primaryRef}
      finalFocus={finalFocus}
    >
      <ResponsiveDialogHeader className="items-center text-center md:text-center">
        {/* The lantern's light, as on the sign-in page: decoration, the title says what this is. */}
        <div
          aria-hidden
          className="mb-2 flex size-20 items-center justify-center rounded-full bg-lantern-glow"
        >
          <LanternMark size={56} />
        </div>
        <ResponsiveDialogTitle className="text-title">{title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription className="text-body text-text">
          {body}
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-3 text-center text-body">
        <p>{where}</p>
        {next !== undefined && <p>{next}</p>}
      </ResponsiveDialogBody>
      {/* The footer and the line under it share the dialog's last row. In the drawer the line takes over the footer's
          bottom padding; the drawer gives way to the dialog at md, as ResponsiveDialog's own query does. */}
      <div className="flex flex-col gap-3">
        <ResponsiveDialogFooter className={skip === undefined ? undefined : "pb-0"}>
          {skip !== undefined && (
            <Button variant="ghost" className="flex-1" onClick={skip.onSkip}>
              {skip.label}
            </Button>
          )}
          <Button ref={primaryRef} className="flex-1" onClick={onPrimary}>
            {primary}
          </Button>
        </ResponsiveDialogFooter>
        {skip !== undefined && (
          <p className="px-4 pb-4 text-center text-caption text-text-muted md:p-0">{skip.later}</p>
        )}
      </div>
    </ResponsiveDialog>
  );
}
