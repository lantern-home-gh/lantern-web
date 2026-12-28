// step-list.tsx: a recipe's method: numbered steps in their sections, the numbers running on across sections as a cook
// counts them.

import type { RecipeStep } from "@app/shared";
import { sectionsOf } from "./ingredient-lines";

/** The steps as numbered lists, one per section, the section's name over its list. */
export function StepList({ steps }: { readonly steps: readonly RecipeStep[] }) {
  const groups = sectionsOf(steps);
  // Where each section's numbering starts, so step 5 is step 5 whatever section it is in.
  const starts = groups.map(
    (_, index) =>
      1 + groups.slice(0, index).reduce((count, group) => count + group.lines.length, 0),
  );
  return (
    <div className="flex flex-col gap-4">
      {groups.map((group, index) => {
        const start = starts[index] ?? 1;
        return (
          <div key={`${group.section ?? ""}-${String(index)}`} className="flex flex-col gap-3">
            {group.section !== null && (
              <h4 className="text-caption font-extrabold tracking-wide text-text-muted uppercase">
                {group.section}
              </h4>
            )}
            <ol start={start} className="flex flex-col gap-3.5">
              {group.lines.map((step, at) => (
                // eslint-disable-next-line @eslint-react/no-array-index-key -- a recipe's steps never move; the key is the place
                <li key={start + at} className="flex gap-3.5">
                  <span
                    aria-hidden
                    className="flex size-7.5 shrink-0 items-center justify-center rounded-pill bg-primary text-body font-extrabold text-primary-foreground"
                  >
                    {start + at}
                  </span>
                  <span className="pt-1 text-body leading-relaxed">{step.text}</span>
                </li>
              ))}
            </ol>
          </div>
        );
      })}
    </div>
  );
}
