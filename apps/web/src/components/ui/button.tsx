// button.tsx: shadcn/ui's Button on Base UI, Maia style, with a spinner while what it asked for is on its way. On the
// display, globals.css raises it to the 56 px touch target.
"use client";

import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { useHeld } from "@/lib/use-held";
import { cn } from "@/lib/utils";
import { Spinner } from "./spinner";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-4xl border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        // Hover mixes in a little foreground instead of fading the fill: a translucent fill over the page loses the
        // text's 4.5:1 (axe measured 3.83:1 for white on the faded teal), while a shade toward the foreground keeps it.
        default:
          "bg-primary text-primary-foreground hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_10%)]",
        outline:
          "border-border bg-input/30 hover:bg-input/50 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-9 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        lg: "h-10 gap-1.5 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-9",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/** The least time the spinner shows, in ms: half a turn, so a quick answer doesn't make it flicker. */
const SPINNER_MS = 500;

/**
 * The look while the spinner shows: at full strength rather than faded, since it's working and not unavailable, and with
 * the button's own icon out of the way, so the spinner takes its place. An icon after the words stays.
 */
const PENDING =
  "data-spinning:opacity-100 data-spinning:[&>svg:not([data-slot=spinner]):not([data-icon=inline-end])]:hidden";

type ButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & {
    /**
     * What a press asked for is on its way: the spinner shows, for half a second at least, and the button can't be
     * pressed. A button given this at all, `false` included, keeps the focus while it's unavailable for any reason.
     */
    readonly pending?: boolean;
    /** Can be pressed again while `pending`, for a write that queues: the next can be made while this one goes. */
    readonly pressableWhilePending?: boolean;
  };

/**
 * A button; `render` swaps the element, as for links. Sizes: default 36 px, xs 24, sm 32, lg 40, and the square icon
 * sizes; the display raises them to 56 px. One that waits for the server takes `pending` (#2089).
 */
function Button({
  className,
  variant = "default",
  size = "default",
  pending,
  pressableWhilePending = false,
  disabled = false,
  focusableWhenDisabled = pending !== undefined,
  ...props
}: ButtonProps) {
  const spinning = useHeld(pending === true, SPINNER_MS);
  return (
    <ButtonPrimitive
      data-slot="button"
      data-spinning={spinning ? "" : undefined}
      aria-busy={pending === true ? true : undefined}
      disabled={disabled || (pending === true && !pressableWhilePending)}
      focusableWhenDisabled={focusableWhenDisabled}
      className={cn(buttonVariants({ variant, size }), PENDING, className)}
      {...props}
      // Only while it shows: children given here, even none, would replace those of a `render` element.
      {...(spinning && {
        children: (
          <>
            <Spinner
              data-icon="inline-start"
              className={size === "xs" || size === "icon-xs" ? "size-3" : undefined}
            />
            {props.children}
          </>
        ),
      })}
    />
  );
}

export { Button, buttonVariants };
