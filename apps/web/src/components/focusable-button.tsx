// focusable-button.tsx: a Button that keeps the keyboard's focus while it can't be pressed, at a limit or while it
// waits, where a disabled one would drop the focus on the page.
"use client";

import type { ComponentProps } from "react";
import { Button } from "@/components/ui/button";

/**
 * A Button for a control that can turn unavailable while someone is on it: Previous at the first photo, − at a
 * stepper's least, Save while it saves. A button that gains `disabled` while it has the focus drops it on the page,
 * even inside a dialog, so the keys a dialog listens for stop reaching it (WCAG 2.4.3). This one uses Base UI's
 * `focusableWhenDisabled` instead: `disabled` becomes `aria-disabled`, so it keeps the focus and its place in the tab
 * order, says it's unavailable, and ignores presses, Enter, and Space (Tab still leaves, and other keys still bubble
 * to the dialog). It looks as a disabled button does, and axe leaves its contrast alone, as for a disabled one.
 *
 * A button that only waits for the server needs no more than Button's own `pending`, which keeps the focus too.
 *
 * Where a press makes the button leave or remount instead, keep it rendered as unavailable, or the focus drops anyway.
 *
 * @param props - A Button's props; `disabled` is the state it can't be pressed in.
 * @param props.focusableWhenDisabled - False makes it an ordinary disabled button, as `IconButton` does unless asked.
 * @returns The button.
 */
export function FocusableButton({
  focusableWhenDisabled = true,
  ...props
}: ComponentProps<typeof Button>) {
  return <Button focusableWhenDisabled={focusableWhenDisabled} {...props} />;
}
