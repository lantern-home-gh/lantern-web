// demo-app.tsx: Lantern's app in the browser demo: boots Lantern's own server in a worker, points the app at it as
// the phone app's host points it at a server, then runs the same AppShell (docs/decisions/1292-browser-demo.md).
"use client";

import { NextIntlClientProvider, useTranslations } from "next-intl";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { DemoStrip } from "@/components/demo-strip";
import { LanternMark } from "@/components/lantern-mark";
import { TIME_ZONE_PARAM } from "@/demo/protocol";
import { connectDemo, relayMedia, routeFetches, type DemoConnection } from "@/demo/transport";
import { serveLocally } from "@/lib/connectivity";
import DisplayPage from "@/app/display/[[...path]]/page";
import { DisplaySurface } from "@/app/display/surface";
import { Button } from "@/components/ui/button";
import { installHost, keepMediaTicket, type LanternHost } from "@/lib/host";
import { navigate } from "@/lib/navigation";
import { clearOfflineCache, keepOfflineCacheInTab } from "@/lib/offline-cache";
import { DemoModeContext } from "@/lib/demo-mode";
import en from "../../../messages/en.json";
import { DemoUnavailableToasts } from "./demo-unavailable";
import { AppShell, TopBarExtraContext } from "./shell";

type Stage = "starting" | "failed" | "ready";

/** The demo's two surfaces, each with its own host: the app as the demo's admin, and the paired wall display (#1298). */
interface DemoHosts {
  readonly app: LanternHost;
  readonly display: LanternHost;
}

/** Where the build puts the server's worker script. */
const WORKER = "/demo-server/server.js";

/** The address the app sends its requests to, which never reaches the network (transport.ts). */
const API_PATH = "/demo-api";

/** Where the build puts the service worker that forwards photos (media-worker.ts). */
const MEDIA_WORKER = "/demo-sw.js";

/** How long to wait for the service worker to take the page before going on without photos. */
const MEDIA_WAIT_MS = 5000;

/**
 * Registers the demo's service worker, which forwards what the app's <img> and <video> tags ask of the demo's
 * address, and answers it. Without one (a private window that turns them off), the demo runs without photos.
 *
 * @param connection - The booted demo.
 * @returns Once the service worker controls the page, or it gave up waiting.
 * Side effects: registers /demo-sw.js for the whole origin, and listens to it.
 */
async function takeMedia(connection: DemoConnection): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  try {
    relayMedia(workers, connection);
    await workers.register(MEDIA_WORKER, { scope: "/" });
    if (workers.controller !== null) return;
    // It claims the page as it activates (media-worker.ts), so this comes without a reload.
    await new Promise<void>((resolve) => {
      workers.addEventListener("controllerchange", () => {
        resolve();
      });
      setTimeout(resolve, MEDIA_WAIT_MS);
    });
  } catch {
    // No photos, and everything else as it is.
  }
}

/**
 * Starts the demo over: a fresh worker, database, and household, by reloading the page.
 */
function startOver(): void {
  window.location.reload();
}

/**
 * The demo's page: a splash while the server boots, then the app, under the demo's strip.
 *
 * @returns The page.
 */
export function DemoApp() {
  const [stage, setStage] = useState<Stage>("starting");
  const [hosts, setHosts] = useState<DemoHosts | null>(null);
  useEffect(() => {
    // Every load is a new demo with a new login, so the offline cache is this tab's alone: a second tab's demo must
    // take neither this one's cache nor its queued writes (offline-cache.ts, #1387).
    keepOfflineCacheInTab();
    // The server is the worker beside the page, so the browser going offline doesn't take it away: queries and writes
    // carry on, and no offline badge shows (connectivity.ts, #1407).
    serveLocally();
    // Aborted when the page unmounts, so a boot finishing late sets nothing.
    const mounted = new AbortController();
    // A function, read after each await: a property check would be narrowed across them.
    const gone = () => mounted.signal.aborted;
    const { origin } = window.location;
    // The server seeds the household in the visitor's zone, so the family's 8 AM reads as their 8 AM (worker.ts).
    const script = new URL(WORKER, origin);
    script.searchParams.set(TIME_ZONE_PARAM, Intl.DateTimeFormat().resolvedOptions().timeZone);
    const worker = new Worker(script, { type: "module" });
    void (async () => {
      try {
        const connection = await connectDemo(worker);
        if (gone()) return;
        const baseUrl = `${origin}${API_PATH}`;
        routeFetches(baseUrl, connection);
        await takeMedia(connection);
        if (gone()) return;
        // Signing out, or a token the server turns away, ends this demo; the next one starts fresh.
        const ending = {
          refused: startOver,
          signOut: () => {
            startOver();
            return Promise.resolve();
          },
        };
        const app: LanternHost = { baseUrl, token: () => connection.token, ...ending };
        const display: LanternHost = { baseUrl, token: () => connection.displayToken, ...ending };
        // The app's first, for the media ticket below, which only an app token mints; images on the display use it too.
        installHost(app);
        const { pathname } = window.location;
        if (!pathname.startsWith("/app") && !pathname.startsWith("/display")) {
          window.history.replaceState(null, "", "/app");
        }
        await keepMediaTicket();
        // What earlier builds of the demo left in IndexedDB goes, and the photo cache with it. This tab's cache is never
        // persisted or restored now (keepOfflineCacheInTab), so the shell's claim finds no owner and empties nothing
        // under the screens (#1387).
        await clearOfflineCache();
        if (gone()) return;
        // The surface the address names, from its first request; ReadyDemo installs the other's as it switches.
        if (onDisplay(window.location.pathname)) installHost(display);
        setHosts({ app, display });
        setStage("ready");
      } catch {
        if (!gone()) setStage("failed");
      }
    })();
    return () => {
      mounted.abort();
      worker.terminate();
    };
  }, []);
  // The browser's locale and zone until the household loads, then the household's (lib/household-intl.tsx).
  const locale = typeof window === "undefined" ? "en" : navigator.language;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return (
    <NextIntlClientProvider locale={locale} timeZone={timeZone} messages={en}>
      {stage === "ready" && hosts !== null ? (
        <ReadyDemo hosts={hosts} />
      ) : (
        <Splash failed={stage === "failed"} />
      )}
    </NextIntlClientProvider>
  );
}

/**
 * Whether an address is the wall display's.
 *
 * @param pathname - The address's path.
 * @returns True under `/display`.
 */
function onDisplay(pathname: string): boolean {
  return pathname.startsWith("/display");
}

/**
 * The demo once booted: the app, or the wall display under `/display`, each with its own host, switched in place so
 * the household in the worker carries on.
 *
 * @param props - The hosts.
 * @param props.hosts - The app's and the display's.
 * @returns The surface the address names.
 */
function ReadyDemo({ hosts }: { readonly hosts: DemoHosts }) {
  const display = onDisplay(usePathname());
  /**
   * Moves to a surface, its host installed before it renders, so its first requests carry its own token.
   *
   * @param to - The surface.
   */
  const goTo = (to: keyof DemoHosts) => {
    installHost(hosts[to]);
    navigate(to === "display" ? "/display" : "/app");
  };
  useEffect(() => {
    // The browser's Back and Forward move between the surfaces too. Next's own listener came first and only schedules
    // its render, so this one installs the host before the other surface mounts.
    const follow = () => {
      installHost(onDisplay(window.location.pathname) ? hosts.display : hosts.app);
    };
    window.addEventListener("popstate", follow);
    return () => {
      window.removeEventListener("popstate", follow);
    };
  }, [hosts]);
  return (
    <DemoModeContext value>
      {display ? (
        <DemoDisplay
          onBack={() => {
            goTo("app");
          }}
        />
      ) : (
        <DemoAppSurface
          onDisplay={() => {
            goTo("display");
          }}
        />
      )}
    </DemoModeContext>
  );
}

/**
 * The app, with the demo's strip in its top bar.
 *
 * @param props - The switch.
 * @param props.onDisplay - Moves to the wall display.
 * @returns The app.
 */
function DemoAppSurface({ onDisplay: toDisplay }: { readonly onDisplay: () => void }) {
  const t = useTranslations("app.demo");
  // Starting over reloads the page, which comes from the network: offline, the browser would show its own offline page
  // in place of the demo, so it says why it waits instead (#1407).
  const startOverWhenOnline = () => {
    if (navigator.onLine) startOver();
    else toast(t("startOverOffline"), { id: "start-over-offline" });
  };
  return (
    <TopBarExtraContext
      value={
        // The watcher rides with the strip, which the shell renders inside its query client.
        <>
          <DemoStrip
            text={t("strip")}
            shortText={t("stripShort")}
            startOverLabel={t("startOver")}
            onStartOver={startOverWhenOnline}
            switchTo={{ label: t("toDisplay"), onSwitch: toDisplay }}
          />
          <DemoUnavailableToasts />
        </>
      }
    >
      <AppShell />
    </TopBarExtraContext>
  );
}

/**
 * The demo's wall display: the display's own page, paired as the demo's display, with a way back to the app.
 *
 * @param props - The way back.
 * @param props.onBack - Moves to the app.
 * @returns The display.
 */
function DemoDisplay({ onBack }: { readonly onBack: () => void }) {
  const t = useTranslations("app.demo");
  return (
    <>
      <DisplaySurface />
      <DisplayPage />
      <Button
        type="button"
        variant="outline"
        className="fixed start-4 bottom-4 z-50 shadow-lg"
        onClick={onBack}
      >
        {t("toApp")}
      </Button>
    </>
  );
}

/**
 * What shows while the server boots, or why it couldn't.
 *
 * @param props - Whether the boot failed.
 * @param props.failed - True once the worker says it couldn't boot.
 * @returns The splash.
 */
function Splash({ failed }: { readonly failed: boolean }) {
  const t = useTranslations("app.demo");
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg p-4 text-center text-text">
      <LanternMark size={64} />
      <h1 className="text-title">{failed ? t("failed") : t("starting")}</h1>
      <p className="max-w-md text-body text-text-muted">
        {failed ? t("failedDetail") : t("startingDetail")}
      </p>
    </main>
  );
}
