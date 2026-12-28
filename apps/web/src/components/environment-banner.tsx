// environment-banner.tsx: the tab at the top of every page outside production, so a dev or local instance is never
// mistaken for the household's real one. Fixed and click-through, so it changes no layout and blocks no tap.

import { cn } from "@/lib/utils";

/** The banner, or nothing in production. */
export function EnvironmentBanner({
  environment,
  label,
  className,
}: {
  readonly environment: "prod" | "dev" | "local";
  readonly label: string;
  readonly className?: string;
}) {
  if (environment === "prod") return null;
  return (
    <div
      role="note"
      aria-label={label}
      data-environment={environment}
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[100] flex justify-center",
        className,
      )}
    >
      <span className="rounded-b-md bg-member-sunflower-fill px-2 py-px text-xs font-medium text-member-sunflower-ink">
        {label}
      </span>
    </div>
  );
}
