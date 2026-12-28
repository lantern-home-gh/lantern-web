// zod-import.ts: lint fixture; zod as a named or default import is reported, and as a namespace or a type isn't.

// @ts-expect-error -- scripts/ can't resolve zod; the rule reads only the syntax.
import zod from "zod";
// @ts-expect-error -- as above.
import { z } from "zod";
// @ts-expect-error -- as above.
import * as ns from "zod";
// @ts-expect-error -- as above.
import type { ZodType } from "zod";

/** One schema from each import. */
export const schemas: unknown[] = [zod.string(), z.number(), ns.boolean()];

/** A type from the type import. */
export type Schema = ZodType;
