// screen-error.tsx: what a screen shows in place of itself when it fails to draw: what happened, Try again, and Reload.

"use client";

import { TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** The words, from the caller. */
export interface ScreenErrorWords {
  readonly title: string;
  readonly body: string;
  readonly retry: string;
  readonly reload: string;
}

/**
 * The failed screen's stand-in.
 *
 * @param props - The stand-in.
 * @param props.words - Its words.
 * @param props.onRetry - Draws the screen again.
 * @param props.onReload - Reloads the page.
 */
export function ScreenError({
  words,
  onRetry,
  onReload,
}: {
  readonly words: ScreenErrorWords;
  readonly onRetry: () => void;
  readonly onReload: () => void;
}) {
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center"
    >
      <TriangleAlertIcon aria-hidden className="size-8 text-member-coral-ink" />
      <h1 className="text-title">{words.title}</h1>
      <p className="text-body text-text-muted">{words.body}</p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" onClick={onRetry}>
          {words.retry}
        </Button>
        <Button type="button" variant="outline" onClick={onReload}>
          {words.reload}
        </Button>
      </div>
    </div>
  );
}
