// spinner.tsx: shadcn/ui's Spinner, Maia style: the turning arc of something on its way, in a button and in the toasts.
import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The arc, 16 px unless its classes say otherwise. Hidden from screen readers, unlike shadcn's: what waits says so
 * itself, a button through `aria-busy` and its words, a toast through its text. Reduced motion holds it still.
 *
 * @param props - An svg's props.
 * @param props.className - More classes, such as a smaller size.
 */
function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <Loader2Icon
      data-slot="spinner"
      aria-hidden
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  );
}

export { Spinner };
