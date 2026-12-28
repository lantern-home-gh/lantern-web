// slider.tsx: shadcn/ui's Slider on Base UI, Maia style: a track with its filled range and a thumb per value, moved by
// pointer or with the arrow keys.
"use client";

import { Slider as SliderPrimitive } from "@base-ui/react/slider";
import { cn } from "@/lib/utils";

/**
 * A slider over a range; `value` and `onValueChange` control it, and Base UI gives it the slider role and the keyboard.
 * Lantern's addition: `thumbLabel`, the thumb's accessible name ("Size"), and `valueText`, its value in words ("100%"),
 * which Base UI puts on the thumb's input, where a screen reader reads them.
 */
function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  thumbLabel,
  valueText,
  ...props
}: SliderPrimitive.Root.Props & {
  readonly thumbLabel?: string;
  readonly valueText?: (value: number) => string;
}) {
  // One thumb per value: a single number is one thumb; none given is a range from min to max, as shadcn's.
  const given = value ?? defaultValue;
  const values = Array.isArray(given) ? given : given === undefined ? [min, max] : [given];

  return (
    <SliderPrimitive.Root
      className={cn("data-horizontal:w-full data-vertical:h-full", className)}
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      thumbAlignment="edge"
      {...props}
    >
      <SliderPrimitive.Control className="relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col">
        <SliderPrimitive.Track
          data-slot="slider-track"
          className="relative grow overflow-hidden rounded-4xl bg-muted select-none data-horizontal:h-3 data-horizontal:w-full data-vertical:h-full data-vertical:w-3"
        >
          <SliderPrimitive.Indicator
            data-slot="slider-range"
            className="bg-primary select-none data-horizontal:h-full data-vertical:w-full"
          />
        </SliderPrimitive.Track>
        {Array.from({ length: values.length }, (_, index) => (
          <SliderPrimitive.Thumb
            data-slot="slider-thumb"
            key={index}
            aria-label={thumbLabel}
            getAriaValueText={
              valueText === undefined
                ? undefined
                : (_formatted, thumbValue) => valueText(thumbValue)
            }
            className="block size-4 shrink-0 rounded-4xl border border-primary bg-white shadow-sm ring-ring/50 transition-colors select-none hover:ring-4 focus-visible:ring-4 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50"
          />
        ))}
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  );
}

export { Slider };
