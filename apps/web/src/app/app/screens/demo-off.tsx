// demo-off.tsx: the line a Settings section shows in the browser demo when what it sets up needs a real server: the
// demo runs in the visitor's browser and connects to nothing else, so its writes there answer `demo_unavailable`.
"use client";

import { InfoIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useDemoMode } from "@/lib/demo-mode";

/**
 * Says, in the browser demo only, that this section is off there and why (SITE-6); nothing anywhere else.
 */
export function DemoOff() {
  const t = useTranslations("app.demo");
  if (!useDemoMode()) return null;
  return (
    <p
      role="note"
      className="flex items-start gap-2 rounded-card border border-border bg-surface p-3 text-body text-text-muted"
    >
      <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {t("off")}
    </p>
  );
}
