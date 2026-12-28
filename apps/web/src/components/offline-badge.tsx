// offline-badge.tsx: the small badge in the display's header and the app's top bar: "Offline" while the server is out
// of reach, how many changes wait for it, and a call to sign in when they wait for a session.
"use client";

import { CloudOffIcon, CloudUploadIcon, LogInIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import { useOffline } from "@/lib/connectivity";
import { useWriteQueue } from "@/lib/offline-writes";
import { cn } from "@/lib/utils";

/** What the badge is about, which picks its icon. */
export type OfflineBadgeKind = "offline" | "waiting" | "signIn";

const ICONS = { offline: CloudOffIcon, waiting: CloudUploadIcon, signIn: LogInIcon } as const;

/**
 * The badge.
 *
 * @param props - What it says.
 * @param props.label - Such as "Offline".
 * @param props.kind - Offline (the default), changes waiting, or waiting for a sign-in.
 * @param props.className - Placement classes.
 */
export function OfflineBadge({
  label,
  kind = "offline",
  className,
}: {
  readonly label: string;
  readonly kind?: OfflineBadgeKind;
  readonly className?: string;
}) {
  const Icon = ICONS[kind];
  return (
    <Badge variant="secondary" role="status" className={cn("shrink-0 gap-1", className)}>
      <Icon aria-hidden />
      {label}
    </Badge>
  );
}

/**
 * The badge as the shells show it, from the connection and the write queue; nothing while the server can be reached
 * and no change waits.
 *
 * @param props - Placement.
 * @param props.className - Placement classes.
 */
export function OfflineStatus({ className }: { readonly className?: string }) {
  const t = useTranslations("app.header");
  const offline = useOffline();
  const { waiting, signIn } = useWriteQueue();
  if (signIn) {
    return (
      <OfflineBadge
        kind="signIn"
        label={t("signInToSend", { count: waiting })}
        className={className}
      />
    );
  }
  if (offline) {
    return (
      <OfflineBadge
        label={waiting > 0 ? t("offlineWaiting", { count: waiting }) : t("offline")}
        className={className}
      />
    );
  }
  if (waiting > 0) {
    return (
      <OfflineBadge kind="waiting" label={t("waiting", { count: waiting })} className={className} />
    );
  }
  return null;
}
