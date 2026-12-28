// route.ts: GET /api/v1/stream, the one Server-Sent Events stream every client holds open (SPEC Section 4.4).

// It opens with the server's build, relays change notices from the process's LISTEN connection, keeps proxies from
// closing it with a comment every 25 s, and closes when the caller's session or device credential stops being valid.

import { getChangeListener, type ChangeListener, type Principal } from "@app/core";
import { STREAM_EVENTS, type ChangeNotice } from "@app/shared";
import { principalResolvers, resolvePrincipal, type PrincipalResolver } from "@/server/principal";
import { defineRoute, type RouteHandler } from "@/server/route";

export const dynamic = "force-dynamic";

/** What the stream depends on; tests shorten the timers and swap the listener and resolvers. */
export interface StreamDependencies {
  /** Anything with the listener's `subscribe`: the process's own, or the browser demo's on PGlite. */
  readonly listener: () => Pick<ChangeListener, "subscribe">;
  readonly resolvers: readonly PrincipalResolver[];
  /** Between heartbeat comments. Below most proxies' idle timeout (nginx and Traefik default to 60 s or more). */
  readonly heartbeatMs: number;
  /**
   * Between checks that the caller is still allowed in: a signed-out session or a revoked display loses the stream.
   * Null never checks, for the browser demo, whose one token can't be revoked and whose database can't take a query
   * outside its request queue (src/demo/server.ts).
   */
  readonly recheckMs: number | null;
  /** The build the server runs, sent in the `hello` that opens every stream. */
  readonly build: string;
}

const DEFAULTS: StreamDependencies = {
  listener: getChangeListener,
  resolvers: principalResolvers,
  heartbeatMs: 25_000,
  recheckMs: 5 * 60_000,
  // Baked in at build time (next.config.ts), as the pages' own copy is, so the two differ only across a deploy.
  build: process.env.APP_BUILD_SHA ?? "unknown",
};

/**
 * Builds the stream route.
 *
 * @param overrides - Dependencies to replace, for tests.
 * @returns The handler; `GET` below is the one Next.js serves.
 */
export function createStreamRoute(overrides: Partial<StreamDependencies> = {}): RouteHandler {
  const deps = { ...DEFAULTS, ...overrides };
  return defineRoute(
    {
      method: "GET",
      auth: "required",
      handler: ({ request, principal }) => openStream(request, principal, deps),
    },
    { resolvers: deps.resolvers },
  );
}

/** The stream, for a signed-in person or a paired display; 401 otherwise. */
export const GET = createStreamRoute();

/**
 * Opens the event stream for an authenticated request.
 *
 * @param request - The request, whose abort signal ends the stream when the client goes away.
 * @param principal - Who opened it; a display's stream watches for its own revocation.
 * @param deps - The listener, resolvers, and timers.
 * @returns A `text/event-stream` response that stays open.
 *
 * Side effects: subscribes to the process's change listener for as long as the stream is open.
 */
function openStream(request: Request, principal: Principal, deps: StreamDependencies): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let open = true;
      const send = (text: string) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          close();
        }
      };
      const close = () => {
        if (!open) return;
        open = false;
        unsubscribe();
        clearInterval(heartbeat);
        clearInterval(recheck);
        request.signal.removeEventListener("abort", close);
        try {
          controller.close();
        } catch {
          // Already closed by the client.
        }
      };
      const unsubscribe = deps.listener().subscribe({
        onChange: (notice: ChangeNotice) => {
          send(`event: ${STREAM_EVENTS.changed}\ndata: ${JSON.stringify(notice)}\n\n`);
          // A display hears about its own revocation at once (DSP-1), not at the next five-minute check; while elevated
          // by a member's PIN too, which once waited for that check and closed without saying why (#1357).
          if (
            (principal.kind === "device" || principal.kind === "device-elevated") &&
            notice.entities.includes("device") &&
            (notice.ids === undefined || notice.ids.includes(principal.deviceId))
          ) {
            void stillAllowed(request, deps.resolvers).then((allowed) => {
              if (allowed) return;
              send(`event: ${STREAM_EVENTS.revoked}\ndata: {}\n\n`);
              close();
            });
          }
        },
        onReset: () => {
          send(`event: ${STREAM_EVENTS.reset}\ndata: {}\n\n`);
        },
      });
      const heartbeat = setInterval(() => {
        send(": ping\n\n");
      }, deps.heartbeatMs);
      const recheck =
        deps.recheckMs === null
          ? undefined
          : setInterval(() => {
              void stillAllowed(request, deps.resolvers).then((allowed) => {
                if (!allowed) close();
              });
            }, deps.recheckMs);
      request.signal.addEventListener("abort", close);
      // `retry` is the browser's own reconnect delay, for clients that don't run Lantern's backoff; the comment
      // confirms the stream is live, and `hello` names the build, so a page from an older one reloads (DSP-9).
      send("retry: 3000\n: connected\n\n");
      send(`event: ${STREAM_EVENTS.hello}\ndata: ${JSON.stringify({ build: deps.build })}\n\n`);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      // Tells nginx (and the proxies that honour it) not to buffer the response.
      "x-accel-buffering": "no",
    },
  });
}

/**
 * Whether the request's credentials still resolve to someone.
 *
 * @param request - The original request; its cookie or device header is checked again.
 * @param resolvers - The principal resolvers.
 * @returns False when the credentials no longer resolve, or resolving them fails.
 */
async function stillAllowed(
  request: Request,
  resolvers: readonly PrincipalResolver[],
): Promise<boolean> {
  try {
    const principal: Principal = await resolvePrincipal(request, resolvers);
    return principal.kind !== "anonymous";
  } catch {
    return false;
  }
}
