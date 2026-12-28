// skeleton.tsx: shadcn/ui's Skeleton, Maia style: a placeholder shape while content loads.
import { cn } from "@/lib/utils";

/** A pulsing placeholder. */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-xl bg-muted", className)}
      {...props}
    />
  );
}

export { Skeleton };
