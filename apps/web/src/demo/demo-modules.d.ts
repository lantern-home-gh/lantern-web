// demo-modules.d.ts: types for the modules the demo's build writes (scripts/build-demo.ts), which exist only there.

declare module "virtual:demo-migrations" {
  import type { Migration } from "@app/core/pglite";

  /** Every migration's SQL, in name order. */
  export const MIGRATIONS: readonly Migration[];
}

declare module "virtual:demo-routes" {
  import type { DemoRoute } from "@/demo/routes";

  /** Every route file under `app/api/v1/`, imported. */
  export const ROUTES: readonly DemoRoute[];
}

declare module "virtual:prisma-query-compiler" {
  /**
   * Hands Prisma's client its query compiler, compiled from the file beside the script, before the first query.
   *
   * @param module - The compiled module.
   */
  export function provideQueryCompiler(module: WebAssembly.Module): void;
}
