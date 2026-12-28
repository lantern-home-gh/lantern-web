// hold.ts: a press held long enough to mean something else (#702): holding a to-do's check, or anyone's chore's (#789),
// chooses who did it, while a tap checks it as before.
"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
} from "react";

/** How long a press must last to be a hold, in ms; `hold-ring` in globals.css fills over the same time. */
export const HOLD_MS = 500;

/** Where a press stands: none, pressed and not yet held, or held (its click still to come, and to be ignored). */
export type HoldState = "idle" | "pressing" | "held";

/** What happens to a press: the pointer goes down, up, or away; the hold's time runs out; or the button is clicked. */
export type HoldEvent = "down" | "up" | "leave" | "timer" | "click";

/** What a step does: start or cancel the hold's timer, act on a hold or a click, or nothing. */
export type HoldAction = "start" | "cancel" | "hold" | "click" | "none";

/**
 * One step of a press. A press let go before its time is an ordinary click (the browser clicks after it); one held
 * through runs the hold, and the click the browser sends when it is let go is ignored. A keyboard's click comes
 * without a press, so it is a click. A held press whose click never comes (a long touch the browser didn't click)
 * starts over at the next press.
 *
 * @param state - Where the press stands.
 * @param event - What happened.
 * @returns Where it stands next, and what to do.
 */
export function holdStep(
  state: HoldState,
  event: HoldEvent,
): { readonly state: HoldState; readonly action: HoldAction } {
  switch (event) {
    case "down":
      return { state: "pressing", action: "start" };
    case "timer":
      return state === "pressing" ? { state: "held", action: "hold" } : { state, action: "none" };
    case "up":
    case "leave":
      return state === "pressing" ? { state: "idle", action: "cancel" } : { state, action: "none" };
    case "click":
      return state === "held"
        ? { state: "idle", action: "none" }
        : { state: "idle", action: "click" };
  }
}

/**
 * A button's press, held or clicked: its handlers, and whether it is being held now (for its ring).
 *
 * @param onHold - What a hold does; without it, the button only clicks.
 * @param onClick - What a click (a tap, a short press, Enter or Space) does. The context-menu key and Shift+F10 do what
 *   a hold does.
 * @returns The handlers to spread on the button, and whether a hold is under way.
 */
export function useHold(
  onHold: (() => void) | undefined,
  onClick: () => void,
): {
  readonly holding: boolean;
  readonly handlers: {
    readonly onClick: () => void;
    readonly onPointerDown?: (event: PointerEvent) => void;
    readonly onPointerUp?: () => void;
    readonly onPointerLeave?: () => void;
    readonly onPointerCancel?: () => void;
    readonly onContextMenu?: (event: MouseEvent) => void;
    readonly onKeyDown?: (event: KeyboardEvent) => void;
  };
} {
  const state = useRef<HoldState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holding, setHolding] = useState(false);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );
  if (onHold === undefined) return { holding: false, handlers: { onClick } };
  const step = (event: HoldEvent) => {
    const next = holdStep(state.current, event);
    state.current = next.state;
    if (next.action === "start" || next.action === "cancel") {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    }
    if (next.action === "start") {
      timer.current = setTimeout(() => {
        step("timer");
      }, HOLD_MS);
    }
    if (next.action === "start") setHolding(true);
    if (next.action === "cancel" || next.action === "hold") setHolding(false);
    if (next.action === "hold") onHold();
    if (next.action === "click") onClick();
  };
  return {
    holding,
    handlers: {
      onClick: () => {
        step("click");
      },
      onPointerDown: (event) => {
        if (event.button === 0) step("down");
      },
      onPointerUp: () => {
        step("up");
      },
      onPointerLeave: () => {
        step("leave");
      },
      // A touch that turns into a scroll cancels the pointer, and so the hold.
      onPointerCancel: () => {
        step("leave");
      },
      // A long touch would open the browser's menu over the check.
      onContextMenu: (event) => {
        event.preventDefault();
      },
      // A keyboard can't hold, so the context-menu key, or Shift+F10, does what a hold does: the keyboard's own way to
      // ask for more about an item (WCAG 2.1.1, #896).
      onKeyDown: (event) => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault();
          onHold();
        }
      },
    },
  };
}
