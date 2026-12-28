// screen-title.tsx: a view's title with the way back to the view above it, for the app's settings pages. In a file of
// its own, so the More screen, which lists those pages, and the pages don't import each other.
"use client";

import { ArrowLeftIcon } from "lucide-react";
import { IconButton } from "@/components/icon-button";
import { useDocumentTitle } from "@/lib/document-title";
import { navigate } from "../router";

/**
 * A view's title with the way back to the view above it, which also names the view in the browser's tab, in front of
 * its section ("Products · Lists · Lantern").
 *
 * @param props - The title, and where Back goes.
 * @param props.title - The view's name.
 * @param props.backTo - The path Back opens.
 * @param props.backLabel - Back's accessible name.
 * Side effects: sets `document.title` while it's shown (useDocumentTitle).
 */
export function ScreenTitle({
  title,
  backTo,
  backLabel,
}: {
  readonly title: string;
  readonly backTo: string;
  readonly backLabel: string;
}) {
  useDocumentTitle(title);
  return (
    <div className="flex items-center gap-2">
      <IconButton
        label={backLabel}
        onClick={() => {
          navigate(backTo);
        }}
      >
        <ArrowLeftIcon />
      </IconButton>
      <h1 className="text-title">{title}</h1>
    </div>
  );
}
