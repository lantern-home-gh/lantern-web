// box-focus.ts: the recipe box takes the focus as it next mounts once a recipe deleted from its page has sent the person
// back to the box, since the control that had the focus left with the recipe's page.

/** Whether a recipe's delete asked the box to take the focus when it next mounts. */
let boxFocusRequested = false;

/**
 * Asks the recipe box to take the focus when it mounts: a recipe deleted from its page goes back to the box, whose
 * heading doesn't exist yet as the delete's dialog closes, so the dialog can't hand the focus to it.
 *
 * Side effects: sets the one-shot request {@link takeBoxFocus} reads.
 */
export function requestBoxFocus(): void {
  boxFocusRequested = true;
}

/**
 * Takes a delete's request for the focus, once: the box calls it as it mounts, so a later visit leaves the focus where
 * it is.
 *
 * Side effects: clears the request.
 *
 * @returns True if the box should take the focus now.
 */
export function takeBoxFocus(): boolean {
  const requested = boxFocusRequested;
  boxFocusRequested = false;
  return requested;
}
