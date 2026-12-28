// collapsible.tsx: shadcn's Collapsible on Base UI, stock: a section that opens and closes under its trigger.
"use client";

import { Collapsible as CollapsiblePrimitive } from "@base-ui/react/collapsible";

/** The section: holds whether it is open (`open` and `onOpenChange`, or `defaultOpen`). */
function Collapsible({ ...props }: CollapsiblePrimitive.Root.Props) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

/** The button that opens and closes it; carries `aria-expanded`. */
function CollapsibleTrigger({ ...props }: CollapsiblePrimitive.Trigger.Props) {
  return <CollapsiblePrimitive.Trigger data-slot="collapsible-trigger" {...props} />;
}

/** What opens and closes; left out of the page while closed. */
function CollapsibleContent({ ...props }: CollapsiblePrimitive.Panel.Props) {
  return <CollapsiblePrimitive.Panel data-slot="collapsible-content" {...props} />;
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent };
