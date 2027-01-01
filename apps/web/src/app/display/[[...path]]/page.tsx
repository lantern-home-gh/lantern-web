// page.tsx: the wall display: unpaired, it shows a pairing code and waits for an admin's approval; paired, it is the
// display shell, and it returns to pairing the moment it is revoked.
"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  PAIRING_NONCE_HEADER,
  ApiError,
  apiFetch,
  pairingCodeResponseSchema,
  pairingPollResponseSchema,
  type PairingCodeResponse,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { AppProviders } from "@/app/app/providers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { clearOfflineCache, keptByUnpairedDisplay, readCacheOwner } from "@/lib/offline-cache";
import { OfflineOwner } from "@/lib/offline-writes";
import { queryKeys } from "@/lib/query-keys";
import { useCurrentDevice } from "@/lib/queries";
import { DisplayShell } from "../shell";

/** The query keys the pairing screen and the device record use, which stay when a display's data goes. */
const PAIRING_KEYS: readonly unknown[] = ["device", "pairing-code", "pairing-poll"];

/** The display page, with its own query client. */
export default function DisplayPage() {
  return (
    <AppProviders>
      <Display />
    </AppProviders>
  );
}

/**
 * Paired or not: the device record decides. A 401 (after revocation) means unpaired; any other failure, such as the
 * server being unreachable, keeps the display on the record it has, from memory or the offline cache (DSP-8).
 */
function Display() {
  const device = useCurrentDevice();
  const client = useQueryClient();
  const unpaired = device.error instanceof ApiError && device.error.problem.status === 401;
  const current = unpaired ? undefined : device.data;

  // Revoked while it was off or offline, a display only learns of it here, and erases what it kept (DSP-8).
  // NOTE: the pairing screen's own queries stay. It mounted first, and removing one it's waiting on would leave it
  // waiting for good (`forgetLastOwner` in lib/offline-cache.ts).
  useEffect(() => {
    if (!unpaired || !keptByUnpairedDisplay(readCacheOwner())) return;
    // Memory first, waiting writes included, so a save the persister put off can't write them back.
    client.getMutationCache().clear();
    client.removeQueries({ predicate: (query) => !PAIRING_KEYS.includes(query.queryKey[0]) });
    void clearOfflineCache();
  }, [unpaired, client]);

  // Revoked or newly paired, the display is a different principal: the last one's cache goes, in IndexedDB and in
  // memory, before the device record is asked for again.
  const restart = async () => {
    await clearOfflineCache();
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== "device" });
    await client.invalidateQueries({ queryKey: queryKeys.devices.current });
  };
  // Beyond the household's plan (HOST-1): the notice, until another display is revoked or the plan changes.
  if (current?.overPlan === true) return <OverPlan />;
  if (current !== undefined) {
    return (
      // The writes queued on the display are stamped as this display's (DSP-8).
      <OfflineOwner value={`device:${current.id}`}>
        <DisplayShell
          device={current}
          onRevoked={() => {
            void restart();
          }}
        />
      </OfflineOwner>
    );
  }
  // data-booting: the boot loader stays over this wait (components/boot-loader.tsx).
  if (device.isPending) return <main data-booting className="min-h-dvh bg-bg" />;
  // Unpaired, or just revoked: the pairing screen; its first successful poll reloads the device record.
  return <Pairing onPaired={restart} />;
}

/**
 * What a display beyond the household's plan shows (HOST-1): why it shows nothing else. It asks for its record again
 * every minute, since its change stream is refused too, so it comes back as soon as it's within the plan.
 *
 * @returns The screen.
 */
function OverPlan() {
  const t = useTranslations("display.overPlan");
  const client = useQueryClient();
  useEffect(() => {
    const timer = setInterval(() => {
      void client.invalidateQueries({ queryKey: queryKeys.devices.current });
    }, 60_000);
    return () => {
      clearInterval(timer);
    };
  }, [client]);
  return (
    <main className="flex min-h-dvh items-center justify-center bg-bg p-8">
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
          <CardDescription>{t("body")}</CardDescription>
        </CardHeader>
      </Card>
    </main>
  );
}

/**
 * The pairing screen: asks for a code with a nonce only this page holds, shows it large, and polls until an admin
 * approves it (the approving poll sets the device cookie). An expired code is replaced by itself, and a code that
 * can't be fetched yet is asked for again: a display may have no touch screen, keyboard, or mouse (#266).
 *
 * @param props - Called once the display is paired.
 * @param props.onPaired - Reloads the device record.
 * @returns The screen.
 */
function Pairing({ onPaired }: { readonly onPaired: () => Promise<void> }) {
  const t = useTranslations("display.pairing");
  const [nonce] = useState(makeNonce);
  const [attempt, setAttempt] = useState(0);
  const code = useQuery<PairingCodeResponse>({
    queryKey: ["pairing-code", nonce, attempt],
    queryFn: ({ signal }) =>
      apiFetch(pairingCodeResponseSchema, "/devices/pairing-codes", {
        method: "POST",
        body: { nonce, viewportWidth: window.innerWidth },
        signal,
      }),
    staleTime: Infinity,
    // Until a code arrives, keep asking: at boot the network may not be up yet, and nobody may be able to tap.
    retry: true,
    retryDelay: (failures) => Math.min(1000 * 2 ** failures, 30_000),
  });
  const poll = useQuery({
    queryKey: ["pairing-poll", code.data?.code ?? ""],
    enabled: code.data !== undefined,
    queryFn: async ({ signal }) => {
      const result = await apiFetch(
        pairingPollResponseSchema,
        `/devices/pairing-codes/${code.data?.code ?? ""}`,
        // In a header, never the query string, which proxies' logs keep (#919).
        { headers: { [PAIRING_NONCE_HEADER]: nonce }, signal },
      );
      if (result.status === "approved") await onPaired();
      return result;
    },
    refetchInterval: 3000,
    retry: false,
  });
  // An answer from the server means the code is gone: expired, or no longer this page's. A network failure only means
  // a later poll may get through, so the code stays up.
  const expired = poll.error instanceof ApiError && poll.error.problem.status < 500;
  useEffect(() => {
    if (!expired) return undefined;
    // NOTE: a pause before asking, so a server that refused every new code at once couldn't be asked in a tight loop.
    const timer = setTimeout(() => {
      setAttempt((n) => n + 1);
    }, 3000);
    return () => {
      clearTimeout(timer);
    };
  }, [expired]);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-bg px-8 text-center text-text">
      <Card className="w-full max-w-lg">
        <CardHeader>
          <CardTitle>
            <h1 className="text-date">{t("heading")}</h1>
          </CardTitle>
          <CardDescription className="text-body">{t("instruction")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          {code.data !== undefined && !expired ? (
            <p
              className="rounded-lg bg-muted px-6 py-4 font-mono text-6xl font-semibold tracking-[0.3em]"
              data-testid="pairing-code"
              aria-label={t("heading")}
            >
              {code.data.code}
            </p>
          ) : (
            <p className="text-body" role="status">
              {t("gettingCode")}
            </p>
          )}
          <p className="text-caption text-text-muted">{t("expires")}</p>
        </CardContent>
      </Card>
    </main>
  );
}

/**
 * A random nonce for the pairing code. `getRandomValues`, not `randomUUID`: a display on a plain-HTTP LAN address
 * isn't a secure context, and there `randomUUID` doesn't exist.
 *
 * @returns 48 hex characters.
 */
function makeNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
