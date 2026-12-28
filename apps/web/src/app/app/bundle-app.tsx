// bundle-app.tsx: Lantern's app inside the mobile app: points the client at the host's server, then runs the same
// AppShell a browser does (docs/decisions/979-app-bundle.md).
"use client";

import { NextIntlClientProvider, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { installHost, keepMediaTicket, waitForHost } from "@/lib/host";
import en from "../../../messages/en.json";
import { AppShell } from "./shell";

/** Where the bundle stands: waiting for the host, outside the mobile app, or set up. */
type Stage = "starting" | "no-host" | "ready";

/**
 * The bundle's app. Nothing renders until the host has set the client up: the API's endpoint, and the first media
 * ticket (or its failure, when offline), so no request or image goes to the app's own origin.
 *
 * Side effects: waits for the host (`waitForHost`), then `installHost`, `keepMediaTicket`, and moves `/` to `/app`, the
 * app's own root, with `replaceState`, which Next.js's router follows.
 */
export function BundleApp() {
  const [stage, setStage] = useState<Stage>("starting");
  useEffect(() => {
    // Aborted when the page unmounts, so a host arriving late sets nothing.
    const mounted = new AbortController();
    // A function, read after each await: a property check would be narrowed across them.
    const gone = () => mounted.signal.aborted;
    void (async () => {
      const host = await waitForHost();
      if (gone()) return;
      if (host === null) {
        setStage("no-host");
        return;
      }
      installHost(host);
      if (!window.location.pathname.startsWith("/app")) {
        window.history.replaceState(null, "", "/app");
      }
      await keepMediaTicket();
      if (!gone()) setStage("ready");
    })();
    return () => {
      mounted.abort();
    };
  }, []);
  // The phone's locale and zone until the household loads, then the household's (lib/household-intl.tsx).
  // `window`, not `navigator`: the build runs on Bun, whose `navigator` has no language.
  const locale = typeof window === "undefined" ? "en" : navigator.language;
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return (
    <NextIntlClientProvider locale={locale} timeZone={timeZone} messages={en}>
      {stage === "ready" && <AppShell />}
      {stage === "no-host" && <NoHost />}
    </NextIntlClientProvider>
  );
}

/** What the bundle says when it's opened outside the mobile app, which it was never built for. */
function NoHost() {
  const t = useTranslations("app.bundle");
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-4 text-center text-body text-text">
      {t("noHost")}
    </main>
  );
}
