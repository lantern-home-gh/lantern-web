// test-support.ts: shared parts of the members route tests: a principal resolver that reads the principal from a
// request header, a seeded household, and a request builder.

// The resolver stands in for @/server/principal through vi.mock, and the household has one member per column of the
// permission table.

import { ANONYMOUS, getDb, hashPin, type Principal } from "@app/core";
import { DEFAULT_DISPLAY_PERMISSIONS } from "@app/shared";
import type { NextRouteContext, RouteHandler } from "@/server/route";

/** The header a test puts its principal in, as JSON. */
export const PRINCIPAL_HEADER = "x-test-principal";

/**
 * Stands in for the real resolver: the principal is whatever the header says, or anonymous without it.
 *
 * @param request - The request.
 * @returns The principal.
 */
export function resolvePrincipal(request: Request): Promise<Principal> {
  const header = request.headers.get(PRINCIPAL_HEADER);
  return Promise.resolve(header === null ? ANONYMOUS : (JSON.parse(header) as Principal));
}

/** The seeded household: one principal per column of the table, and the members' ids. */
export interface Seed {
  readonly admin: Principal;
  readonly adult: Principal;
  readonly child: Principal;
  readonly contributor: Principal;
  readonly display: Principal;
  /** The same display while the admin's PIN elevates it: the admin's column, less what no display does. */
  readonly elevatedAdmin: Principal;
  readonly ids: { admin: string; adult: string; child: string; contributor: string };
}

/**
 * Creates the household, four members (the admin with a login and a PIN, the adult with a login), and no sessions.
 *
 * @returns The principals and ids.
 * Side effect: writes `household`, `user`, `member`, and `member_pin` rows.
 */
export async function seedHousehold(): Promise<Seed> {
  const db = getDb();
  await db.household.create({
    data: { name: "The Does", timezone: "Europe/London", locale: "en-GB" },
  });
  const joUser = await db.user.create({
    data: { id: "user-jo", name: "Jo", email: "jo@example.com" },
  });
  const samUser = await db.user.create({
    data: { id: "user-sam", name: "Sam", email: "sam@example.com" },
  });
  const jo = await db.member.create({
    data: {
      name: "Jo",
      color: "coral",
      role: "admin",
      userId: joUser.id,
      sortOrder: 0,
      pin: { create: { pinHash: await hashPin("2468") } },
    },
  });
  const sam = await db.member.create({
    data: { name: "Sam", color: "mint", role: "adult", userId: samUser.id, sortOrder: 1 },
  });
  const kit = await db.member.create({
    data: { name: "Kit", color: "sky", role: "child", sortOrder: 2 },
  });
  const gran = await db.member.create({
    data: { name: "Gran", color: "lavender", role: "contributor", sortOrder: 3 },
  });
  return {
    admin: { kind: "user", userId: joUser.id, memberId: jo.id, role: "admin" },
    adult: { kind: "user", userId: samUser.id, memberId: sam.id, role: "adult" },
    child: { kind: "user", userId: "user-kit", memberId: kit.id, role: "child" },
    contributor: { kind: "user", userId: "user-gran", memberId: gran.id, role: "contributor" },
    // A UUID, as a real display's id is: writes that record where they were made store it in a uuid column.
    display: {
      kind: "device",
      deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
      permissions: DEFAULT_DISPLAY_PERMISSIONS,
    },
    elevatedAdmin: {
      kind: "device-elevated",
      deviceId: "0190f3a0-0000-7000-8000-0000000000d1",
      memberId: jo.id,
      role: "admin",
    },
    ids: { admin: jo.id, adult: sam.id, child: kit.id, contributor: gran.id },
  };
}

/**
 * Calls a route handler as a client would.
 *
 * @param handler - The handler.
 * @param method - The HTTP method.
 * @param path - The path, with the query string.
 * @param options - The principal (none for an anonymous request), the JSON body, and the path params.
 * @param options.principal - Who sends it.
 * @param options.body - Sent as JSON.
 * @param options.params - The dynamic segments Next.js would pass.
 * @param options.headers - Extra request headers, such as a device cookie.
 * @returns The response.
 */
export function call(
  handler: RouteHandler,
  method: string,
  path: string,
  options: {
    principal?: Principal;
    body?: unknown;
    params?: Record<string, string>;
    /** Extra request headers, such as a device cookie. */
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (options.principal !== undefined) {
    headers.set(PRINCIPAL_HEADER, JSON.stringify(options.principal));
  }
  if (options.body !== undefined) headers.set("content-type", "application/json");
  const context: NextRouteContext = { params: Promise.resolve(options.params ?? {}) };
  return handler(
    new Request(`http://localhost:3000${path}`, {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    context,
  );
}
