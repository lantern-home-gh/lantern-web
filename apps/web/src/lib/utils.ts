// utils.ts: helpers the components import from "@/lib/utils".

import { createCn } from "cn/config";

/**
 * Joins class names and resolves conflicting Tailwind classes, so a component's defaults can be overridden. The
 * merger can't read globals.css, so it is told what Lantern's own utilities are: the type scale (`text-body`,
 * `text-title`, ...) is font sizes, or it takes them for colours and drops either them or the colour class next to
 * them; and `rounded-card`, `rounded-event`, and `rounded-pill` are radii, or it keeps a primitive's `rounded-2xl`
 * beside them and the winner depends on the order Tailwind writes its CSS in.
 */
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: ["date", "title", "event", "body", "caption"] }],
      rounded: [{ rounded: ["card", "event", "pill"] }],
    },
  },
});

/**
 * The classes that mark something made or changed offline and still waiting for the server (DSP-8): a dashed outline
 * in the text colour, inside the element's box. Put them on the row or block, beside `data-pending`.
 *
 * @param pending - Whether it waits.
 * @returns The classes, or nothing.
 */
export function pendingOutline(pending: boolean): string | false {
  return pending && "outline-2 outline-offset-[-2px] outline-current outline-dashed";
}
