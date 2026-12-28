// plan-notice.tsx: the notice where something the household's hosted plan leaves out would be: what it is,
// that it comes with Lantern Full, and the way to upgrade for whoever can.
"use client";

import { SparklesIcon } from "lucide-react";
import type { ReactNode } from "react";
import { buttonVariants } from "@/components/ui/button";

export interface PlanNoticeProps {
  /** The heading, such as "The budget comes with Lantern Full". */
  readonly title: string;
  /** A line on what it is, or who can upgrade. */
  readonly children: ReactNode;
  /** The upgrade link's label and address; left out where nobody here can upgrade. */
  readonly upgrade?: { readonly label: string; readonly href: string };
}

/**
 * A card in place of a left-out section: a heading, a line, and, for an admin of a household with an upgrade address,
 * a link to upgrade, opening the control plane in a new tab.
 *
 * @param props - The words and the optional link.
 * @param props.title - The heading.
 * @param props.children - The line under it.
 * @param props.upgrade - The upgrade link, if any.
 */
export function PlanNotice({ title, children, upgrade }: PlanNoticeProps) {
  return (
    <section
      role="note"
      aria-label={title}
      className="flex flex-col items-start gap-3 rounded-card border border-border bg-surface p-4"
    >
      <div className="flex items-start gap-2">
        <SparklesIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="text-body text-text-muted">{children}</p>
        </div>
      </div>
      {upgrade !== undefined && (
        <a
          href={upgrade.href}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants()}
        >
          {upgrade.label}
        </a>
      )}
    </section>
  );
}
