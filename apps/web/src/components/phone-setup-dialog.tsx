// phone-setup-dialog.tsx: the dialog that takes Lantern from a computer to a phone: a code to scan, the address to type,
// and how to put it on the home screen and turn notifications on.

// The caller words everything and works out the address, so this only lays it out.
"use client";

import { QrCode } from "@/components/qr-code";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  type ResponsiveDialogProps,
} from "@/components/responsive-dialog";
import { Button } from "@/components/ui/button";

export interface PhoneSetupDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /**
   * Where the focus goes as it closes, as `ResponsiveDialog` takes it: the control that opened it. Without it, the
   * focus goes to whatever had it as the dialog opened, which isn't that control where a press doesn't focus a button
   * (Safari, and every browser on an iPad).
   */
  readonly finalFocus?: ResponsiveDialogProps["finalFocus"];
  /** Where Lantern opens on the phone, which the code carries: this server's app, such as `https://lantern.example/app`. */
  readonly url: string;
  readonly labels: {
    /** "Get Lantern on your phone". */
    readonly title: string;
    /** How to use the code or the address. */
    readonly description: string;
    /** The code's accessible name, what scanning it does: "Opens Lantern on your phone". */
    readonly code: string;
    /** The address in words, to type: "Address: https://lantern.example/app". */
    readonly address: string;
    /** Shown while the address names the computer itself (`localhost`), which a phone can't open; null otherwise. */
    readonly loopback: string | null;
    /** What to do on the phone, in order. */
    readonly steps: readonly string[];
    readonly close: string;
  };
}

/**
 * The phone dialog: a centred card from md up, a drawer on a phone. There's no "I've done this": the server sees the
 * phone's app token or its notifications, and the step ticks by itself.
 *
 * The focus goes to `finalFocus` as it closes, which the caller points at the control that opened it.
 *
 * @param props - Whether it's open, where the focus goes after, the address, and the words.
 * @param props.open - Whether it shows.
 * @param props.onOpenChange - Called with false as Close, Escape, or a press outside closes it.
 * @param props.finalFocus - Where the focus goes as it closes.
 * @param props.url - The address the code carries.
 * @param props.labels - The title, description, the code's name, the address line, the note, the steps, and Close.
 * @returns The dialog.
 */
export function PhoneSetupDialog({
  open,
  onOpenChange,
  finalFocus,
  url,
  labels,
}: PhoneSetupDialogProps) {
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      finalFocus={finalFocus}
      className="sm:max-w-md"
    >
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>{labels.title}</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>{labels.description}</ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2">
          <QrCode value={url} label={labels.code} />
          {/* Selectable, so it can be copied to send to the phone another way. */}
          <p className="text-center text-body break-all select-text">{labels.address}</p>
        </div>
        {labels.loopback !== null && (
          <p className="rounded-card bg-surface-muted p-3 text-caption">{labels.loopback}</p>
        )}
        <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-body">
          {labels.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button
          type="button"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {labels.close}
        </Button>
      </ResponsiveDialogFooter>
    </ResponsiveDialog>
  );
}
