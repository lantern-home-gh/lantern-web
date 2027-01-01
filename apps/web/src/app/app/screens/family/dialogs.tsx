// dialogs.tsx: the app's form and confirm dialogs, and the Family screen's: set a PIN, give or reset a login, and
// confirm a deactivation or a login removal.

// Each one validates in place, sends through the mutation it is given, and shows why a request failed. Forms are a
// ResponsiveDialog (a drawer on phones); confirmations are an AlertDialog.

"use client";

import { ApiError, PASSWORD_LENGTH, pinSchema } from "@app/shared";
import { useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import * as z from "zod";
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  type ResponsiveDialogProps,
} from "@/components/responsive-dialog";
import { TextField } from "@/components/text-field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

/** Why a request failed; keys under `app.family.failures`. */
export type Failure =
  | "lastAdmin"
  | "retry"
  | "emailTaken"
  | "commonPassword"
  | "pinNotAllowed"
  | "keysUnreadable"
  | "bucketNotOurs"
  | "invalid"
  | "unavailable";

/**
 * Maps an error from the members API to a message key.
 *
 * @param error - What the mutation rejected with.
 * @returns The key.
 */
export function failureOf(error: unknown): Failure {
  if (!(error instanceof ApiError)) return "unavailable";
  switch (error.problem.code) {
    case "last_admin":
      return "lastAdmin";
    case "retry":
      return "retry";
    case "email_taken":
      return "emailTaken";
    case "common_password":
      return "commonPassword";
    case "pin_not_allowed":
      return "pinNotAllowed";
    case "keys_unreadable":
      return "keysUnreadable";
    case "bucket_other_household":
    case "bucket_marker_unreadable":
      return "bucketNotOurs";
    default:
      // Any other refusal is the request's, not the server being out of reach: a 404 is a code or member that's gone,
      // which once read as "can't reach the server" (#1337). Only a 5xx, or no answer at all, is unavailable.
      return error.status >= 400 && error.status < 500 ? "invalid" : "unavailable";
  }
}

/**
 * A dialog's final focus for an action that can take away the control that opened the dialog: once the action has
 * succeeded, the focus goes to `after`, since going back to a control that has left drops it on the page (#1397);
 * otherwise, as after Cancel, it goes back to that control (Base UI's default).
 *
 * @param after - Where the focus goes after a success; none, or null from it, keeps the default.
 * @returns `succeeded`, to call once the action has succeeded and before the dialog closes, and `finalFocus`, for the
 *   dialog's popup.
 */
function useFocusAfterSuccess(after?: () => HTMLElement | null): {
  readonly succeeded: () => void;
  readonly finalFocus: () => HTMLElement | true;
} {
  const succeededRef = useRef(false);
  return {
    succeeded: () => {
      succeededRef.current = true;
    },
    finalFocus: () => {
      // Read once per closing, so a dialog that opens again starts from its default.
      const succeeded = succeededRef.current;
      succeededRef.current = false;
      return (succeeded ? after?.() : null) ?? true;
    },
  };
}

/**
 * The dialog an element is in.
 *
 * @param element - The element.
 * @returns The nearest dialog's panel, or null outside one.
 */
export function dialogOf(element: Element | null): HTMLElement | null {
  return element?.closest<HTMLElement>('[role="dialog"]') ?? null;
}

export interface FormDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  /** What the form does, under the title; left out where the title says it all, as editing one thing does. */
  readonly description?: string;
  readonly submitLabel: string;
  /** Sends the form; a rejection is shown as a failure message. */
  readonly onSubmit: () => Promise<void>;
  /** Checks the fields; returns false (after marking them) when the form can't be sent. */
  readonly validate: () => boolean;
  readonly children: ReactNode;
  /** Words a failure for the screen; the Family screen's words by default. */
  readonly failureText?: (failure: Failure) => string;
  /**
   * Where the focus goes as the dialog closes once `onSubmit` has succeeded, for a submit that takes away the control
   * that opened the dialog, such as deleting an event; without it, the focus goes back to that control.
   */
  readonly focusAfterSubmit?: () => HTMLElement | null;
  /**
   * Where the focus goes however the dialog closes, for one opened from a menu: the item chosen has left with the menu
   * by then, so there is no control to go back to. `focusAfterSubmit` comes first after a success.
   */
  readonly focusAfterClose?: () => HTMLElement | null;
  /** Where the focus goes as it opens, instead of `ResponsiveDialog`'s default. */
  readonly initialFocus?: ResponsiveDialogProps["initialFocus"];
}

/** A dialog around a form: cancel and submit, pending state, and the failure line. */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  onSubmit,
  validate,
  children,
  failureText,
  focusAfterSubmit,
  focusAfterClose,
  initialFocus,
}: FormDialogProps) {
  const t = useTranslations("app.family");
  const focusAfter = useFocusAfterSuccess(focusAfterSubmit);
  const formRef = useRef<HTMLFormElement>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  // The last failure goes when the dialog opens or closes, however its parent does it, so a reopened dialog starts
  // clean; a parent that opens it by setting `open` never calls `onOpenChange` (#1374).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setFailure(null);
  }

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (!validate()) return;
    setPending(true);
    setFailure(null);
    try {
      await onSubmit();
      focusAfter.succeeded();
      onOpenChange(false);
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      initialFocus={initialFocus}
      finalFocus={() => {
        const target = focusAfter.finalFocus();
        // NOTE: this runs once the exit has played, by when the focus may have moved on: into a dialog this one gave
        // way to, or to where a question over it sent the focus. It stays there (#2066).
        const popup = dialogOf(formRef.current);
        const focused = document.activeElement;
        if (popup !== null && focused !== document.body && !popup.contains(focused)) return false;
        return target === true ? (focusAfterClose?.() ?? true) : target;
      }}
    >
      {/* `contents`: the header, body, and footer lay out in the dialog's or drawer's own rows. */}
      <form
        ref={formRef}
        onSubmit={(event) => {
          void submit(event);
        }}
        className="contents"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{title}</ResponsiveDialogTitle>
          {description !== undefined && (
            <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
          )}
        </ResponsiveDialogHeader>
        <ResponsiveDialogBody className="flex flex-col gap-4">
          {children}
          {failure !== null && (
            <p role="alert" className="text-body text-member-coral-ink">
              {failureText === undefined ? t(`failures.${failure}`) : failureText(failure)}
            </p>
          )}
        </ResponsiveDialogBody>
        <ResponsiveDialogFooter>
          <Button
            type="button"
            variant="outline"
            className="flex-1 sm:flex-none"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t("dialogs.cancel")}
          </Button>
          <Button type="submit" className="flex-1 sm:flex-none" pending={pending}>
            {pending ? t("dialogs.saving") : submitLabel}
          </Button>
        </ResponsiveDialogFooter>
      </form>
    </ResponsiveDialog>
  );
}

export interface PinDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly memberName: string;
  readonly onSubmit: (pin: string) => Promise<void>;
}

/** Sets a member's PIN: 4 to 6 digits. */
export function PinDialog({ open, onOpenChange, memberName, onSubmit }: PinDialogProps) {
  const t = useTranslations("app.family.dialogs");
  const errors = useTranslations("setup.errors");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | undefined>(undefined);
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setPin("");
          setError(undefined);
        }
        onOpenChange(next);
      }}
      title={t("pinTitle", { name: memberName })}
      description={t("pinBody")}
      submitLabel={t("save")}
      validate={() => {
        const ok = pinSchema.safeParse(pin).success;
        setError(ok ? undefined : errors("pin"));
        return ok;
      }}
      onSubmit={() => onSubmit(pin)}
    >
      <TextField
        label={t("pin")}
        name="pin"
        inputMode="numeric"
        autoComplete="off"
        value={pin}
        error={error}
        onChange={(event) => {
          setPin(event.target.value);
        }}
      />
    </FormDialog>
  );
}

export interface LoginDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly memberName: string;
  /** The current email, for a reset; empty for a first login. */
  readonly email: string;
  readonly onSubmit: (email: string, password: string) => Promise<void>;
}

const emailSchema = z.email();

/** Gives a member a login, or resets the one they have: email and password. */
export function LoginDialog({ open, onOpenChange, memberName, email, onSubmit }: LoginDialogProps) {
  const t = useTranslations("app.family.dialogs");
  const errors = useTranslations("setup.errors");
  const [form, setForm] = useState({ email, password: "" });
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  // Opening starts from the member's current email and no password, and closing drops what was typed. The parent opens
  // it by setting `open`, which never calls `onOpenChange`, so this follows `open` itself (#1374).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setForm({ email, password: "" });
    setFieldErrors({});
  }
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("loginTitle", { name: memberName })}
      description={t("loginBody")}
      submitLabel={t("save")}
      validate={() => {
        const next: { email?: string; password?: string } = {};
        if (!emailSchema.safeParse(form.email.trim()).success) next.email = errors("email");
        if (
          form.password.length < PASSWORD_LENGTH.min ||
          form.password.length > PASSWORD_LENGTH.max
        ) {
          next.password = errors("password");
        }
        setFieldErrors(next);
        return Object.keys(next).length === 0;
      }}
      onSubmit={() => onSubmit(form.email.trim(), form.password)}
    >
      <TextField
        label={t("email")}
        name="email"
        type="email"
        autoComplete="off"
        value={form.email}
        error={fieldErrors.email}
        onChange={(event) => {
          setForm({ ...form, email: event.target.value });
        }}
      />
      <TextField
        label={t("password")}
        description={t("passwordHelp")}
        name="password"
        type="password"
        autoComplete="new-password"
        value={form.password}
        error={fieldErrors.password}
        onChange={(event) => {
          setForm({ ...form, password: event.target.value });
        }}
      />
    </FormDialog>
  );
}

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => Promise<void>;
  /**
   * Where the focus goes as the dialog closes once `onConfirm` has succeeded, for an action that takes away the control
   * that opened the dialog, such as a delete; without it, the focus goes back to that control, as after Cancel.
   */
  readonly focusAfterConfirm?: () => HTMLElement | null;
}

/**
 * Asks before something that takes effect at once, such as a deactivation: shadcn's AlertDialog, which keeps focus
 * until the person answers. The confirming button waits for the request and shows why it failed, if it did.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
  focusAfterConfirm,
}: ConfirmDialogProps) {
  const t = useTranslations("app.family");
  const focusAfter = useFocusAfterSuccess(focusAfterConfirm);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  async function confirm() {
    setPending(true);
    setFailure(null);
    try {
      await onConfirm();
      focusAfter.succeeded();
      onOpenChange(false);
    } catch (error) {
      setFailure(failureOf(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFailure(null);
        onOpenChange(next);
      }}
    >
      <AlertDialogContent finalFocus={focusAfter.finalFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>{t("dialogs.cancel")}</AlertDialogCancel>
          <Button
            pending={pending}
            onClick={() => {
              void confirm();
            }}
          >
            {pending ? t("dialogs.saving") : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
