// settings-section.tsx: a section of a settings screen (SPEC Section 8.10): a shadcn Card (card radius, extra-bold
// heading) whose heading labels the section for screen readers, with the description and the section's controls below.
"use client";

import { useId, type ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface SettingsSectionProps {
  readonly title: string;
  readonly description?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}

/** The section: a `section` named by the `h2` in its card's title (CardTitle itself is a `div`). */
export function SettingsSection({ title, description, children, className }: SettingsSectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={className}>
      <Card className="rounded-card">
        <CardHeader>
          <CardTitle className="font-extrabold">
            <h2 id={id}>{title}</h2>
          </CardTitle>
          {description !== undefined && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        {children !== undefined && (
          <CardContent className="flex flex-col items-start gap-3">{children}</CardContent>
        )}
      </Card>
    </section>
  );
}

/** Classes for a list of rows drawn as one card with rules between, like NavList: put shadcn Items in it. */
export const LIST_CARD =
  "flex flex-col divide-y divide-border overflow-hidden rounded-card border bg-card";
