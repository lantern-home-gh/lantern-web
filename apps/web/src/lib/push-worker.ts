// push-worker.ts: what the service worker does with a push, as plain functions it calls (sw.ts): the notification a
// payload shows, and which open tab a tap goes to.

/** A notification to show: its title, and the options `showNotification` takes. */
export interface ShownNotification {
  readonly title: string;
  readonly body: string;
  readonly tag: string | undefined;
  /** The path a tap opens, kept in the notification's `data`. */
  readonly path: string;
}

/** Shown when a payload can't be read: a push must show something (`userVisibleOnly`), and nothing it says is lost. */
const FALLBACK: ShownNotification = { title: "Lantern", body: "", tag: undefined, path: "/app" };

/**
 * The notification for a push's payload, as `sendPush` sends it (pushPayloadSchema in @app/shared), read without zod
 * to keep the service worker small. A path that isn't Lantern's own (`//host`, or none) opens Home instead.
 *
 * @param text - The push's data as text, or null for a push without any.
 * @returns What to show.
 */
export function notificationFor(text: string | null): ShownNotification {
  let data: unknown;
  try {
    data = JSON.parse(text ?? "null");
  } catch {
    return FALLBACK;
  }
  if (typeof data !== "object" || data === null) return FALLBACK;
  const { title, body, path, tag } = data as Record<string, unknown>;
  return {
    title: typeof title === "string" && title !== "" ? title : FALLBACK.title,
    body: typeof body === "string" ? body : "",
    tag: typeof tag === "string" ? tag : undefined,
    path: typeof path === "string" && /^\/(?!\/)/u.test(path) ? path : FALLBACK.path,
  };
}

/** The parts of an open tab a tap looks at. */
export interface OpenTab {
  readonly url: string;
}

/**
 * The open tab a tap should take over: one already on the surface the path is on (the app's tabs for an app path),
 * the first of them, or none, so a new one opens.
 *
 * @param tabs - The service worker's window clients, in the browser's order.
 * @param path - Where the notification goes.
 * @param origin - Lantern's origin, the service worker's own.
 * @returns The tab, or undefined.
 */
export function tabFor<Tab extends OpenTab>(
  tabs: readonly Tab[],
  path: string,
  origin: string,
): Tab | undefined {
  const surface = path.split("/")[1] ?? "";
  return tabs.find((tab) => {
    const url = new URL(tab.url);
    return url.origin === origin && url.pathname.split("/")[1] === surface;
  });
}
