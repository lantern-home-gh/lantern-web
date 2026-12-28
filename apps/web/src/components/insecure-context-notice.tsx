// insecure-context-notice.tsx: the blocking notice every page shows when Lantern is served over plain HTTP from
// anywhere but this machine: without HTTPS there is no offline mode, no notifications, and no wake lock.
"use client";

import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  acknowledgeInsecureContext,
  shouldShowInsecureContextNotice,
  subscribeInsecureContext,
} from "@/lib/insecure-context";

/**
 * A modal that can't be closed except by "Continue anyway", which is remembered on this browser so the notice is
 * read once per browser rather than on every page. Decided after mount, from `window.location`, because the server
 * can't know what the browser's address bar says (a proxy may terminate TLS, SPEC Section 11).
 */
export function InsecureContextNotice() {
  const t = useTranslations("httpsNotice");
  // Server snapshot: closed. The client reads the address bar and storage once hydrated.
  const shouldShow = useSyncExternalStore(
    subscribeInsecureContext,
    shouldShowInsecureContextNotice,
    () => false,
  );
  // Closed for this page even when storage refused to remember it.
  const [dismissed, setDismissed] = useState(false);
  const open = shouldShow && !dismissed;

  function acknowledge() {
    acknowledgeInsecureContext();
    setDismissed(true);
  }

  return (
    <Dialog open={open} onOpenChange={() => undefined} modal>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("body")}</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-6 text-body">
          <li>{t("loses.offline")}</li>
          <li>{t("loses.notifications")}</li>
          <li>{t("loses.wakeLock")}</li>
        </ul>
        <p className="text-body text-text-muted">{t("fix")}</p>
        <DialogFooter>
          <Button variant="secondary" onClick={acknowledge}>
            {t("continue")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
