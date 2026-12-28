// update-notice.tsx: the app's notice that a new build of Lantern is running: a short line and a Reload button in the
// top bar. The app never reloads by itself, since someone may be halfway through a form.
"use client";

import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface UpdateNoticeProps {
  /** Such as "Lantern was updated". */
  readonly text: string;
  /** The button's label, such as "Reload". */
  readonly action: string;
  readonly onReload: () => void;
  readonly className?: string;
}

/** The notice: muted text and an outline button, kept on one line. */
export function UpdateNotice({ text, action, onReload, className }: UpdateNoticeProps) {
  return (
    <div role="status" className={cn("flex min-w-0 items-center gap-2", className)}>
      <span className="truncate text-caption text-text-muted">{text}</span>
      <Button type="button" variant="outline" size="sm" onClick={onReload}>
        <RefreshCwIcon aria-hidden />
        {action}
      </Button>
    </div>
  );
}
