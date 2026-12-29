// use-pressed.ts: which of several buttons that wait together was pressed, so only that one spins: Approve and Deny on a
// row, say, or Save and the arrows of one editor.
"use client";

import { useState } from "react";

/** What a button of the group takes, as its props. */
export interface PressedProps {
  /** It was the one pressed, and what it asked for is on its way. */
  readonly pending: boolean;
  /** Any of them is waiting, so none can be pressed. */
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/**
 * Buttons that share a write, or whose screen allows one write at a time. The one pressed spins, the others only wait.
 * It's forgotten once the wait is over, so a later write that no button here asked for spins none of them.
 *
 * @param waiting - Whether a write any of them can ask for is on its way.
 * @returns A button's props, given a key that's its own in the group and what it does. A submit button needs no action:
 *   its form has it.
 */
export function usePressed(waiting: boolean): (key: string, onPress?: () => void) => PressedProps {
  const [pressed, setPressed] = useState<string | null>(null);
  const [wasWaiting, setWasWaiting] = useState(waiting);
  if (waiting !== wasWaiting) {
    setWasWaiting(waiting);
    // Only as a wait ends: a press comes a moment before its write starts, or a PIN's time before it on a display.
    if (!waiting) setPressed(null);
  }
  return (key, onPress) => ({
    pending: waiting && pressed === key,
    disabled: waiting,
    onClick: () => {
      setPressed(key);
      onPress?.();
    },
  });
}
