// immich-section.tsx: Settings → Integrations' Immich section: the address and key, tested and saved; the connection's
// version, last sync, and error; the albums to show; and Disconnect.
"use client";

import { ApiError, type IntegrationsStatus, type Temporal } from "@app/shared";
import { RefreshCwIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { ImmichAlbumChooser } from "@/components/photos/immich-album-chooser";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useImmichAlbums, useImmichConnection } from "@/lib/queries";
import { ConfirmDialog } from "../family/dialogs";
import {
  useChooseImmichAlbum,
  useConnectImmich,
  useDisconnectImmich,
  useSetImmichUploadsAlbum,
  useSetImmichVideos,
  useSyncImmich,
} from "./immich-writes";

/** The failures a save can show in words, by the problem's code; anything else is `failed`. */
const KNOWN_FAILURES = [
  "immich_unreachable",
  "immich_unauthorized",
  "immich_unsupported",
  "immich_bad_response",
  "api_key_required",
  "validation",
] as const;

type Failure = (typeof KNOWN_FAILURES)[number] | "failed";

/**
 * Why a write failed, in the words the section has for it.
 *
 * @param error - What the write threw.
 * @returns The failure.
 */
function failureOf(error: unknown): Failure {
  const code = error instanceof ApiError ? error.problem.code : undefined;
  return KNOWN_FAILURES.find((known) => known === code) ?? "failed";
}

/**
 * The section (PHO-1, PHO-5, OPS-3). The key is a password field never filled from the server, which never sends it
 * back; left blank, a save keeps the stored key while the address stays on the same server.
 *
 * @param props - The status's Immich entry and how to word a time.
 * @param props.status - Its address, linked albums, last sync, and error; null while not connected.
 * @param props.ago - Words an instant as how long ago it was.
 * @returns The section.
 */
export function ImmichSection({
  status,
  ago,
}: {
  readonly status: IntegrationsStatus["immich"];
  readonly ago: (instant: Temporal.Instant) => string;
}) {
  const t = useTranslations("app.integrations.immich");
  const connection = useImmichConnection(true);
  const current = connection.data ?? null;
  const connected = current !== null;
  const albums = useImmichAlbums(connected);
  const connect = useConnectImmich();
  const disconnect = useDisconnectImmich();
  const syncNow = useSyncImmich();
  const setVideos = useSetImmichVideos();
  const setUploadsAlbum = useSetImmichUploadsAlbum();
  const videosId = useId();
  const choose = useChooseImmichAlbum();
  // The address as edited; null shows the stored one.
  const [address, setAddress] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [confirming, setConfirming] = useState(false);
  const shownAddress = address ?? current?.address ?? "";
  // Asked for here, or due or under way on the server.
  const syncing = syncNow.isPending || current?.syncing === true;

  async function save() {
    setFailure(null);
    try {
      await connect.mutateAsync({
        address: shownAddress.trim(),
        ...(apiKey.trim() === "" ? {} : { apiKey: apiKey.trim() }),
      });
      setAddress(null);
      setApiKey("");
    } catch (error) {
      setFailure(failureOf(error));
    }
  }

  const syncLine =
    status === null
      ? null
      : status.errorCode !== null
        ? t(`errors.${status.errorCode}`)
        : status.lastSyncedAt === null
          ? t("notYet")
          : t("synced", { when: ago(status.lastSyncedAt) });

  return (
    <SettingsSection title={t("title")} description={t("description")}>
      {current !== null && (
        <div className="flex flex-col gap-1">
          <p className="text-body font-semibold">
            {t("connectedTo", {
              address: current.address,
              version: current.version,
            })}
          </p>
          {syncLine !== null && (
            <p
              role="status"
              className={
                status?.errorCode == null
                  ? "text-body text-text-muted"
                  : "text-body text-member-coral-ink"
              }
            >
              {syncLine}
            </p>
          )}
          {/* Syncing while due or under way, until the sync's own notice says it ended (PHO-1). */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            disabled={syncing}
            onClick={() => {
              setFailure(null);
              syncNow.mutateAsync({}).catch((error: unknown) => {
                setFailure(failureOf(error));
              });
            }}
          >
            <RefreshCwIcon
              className={syncing ? "animate-spin motion-reduce:animate-none" : undefined}
            />
            {syncing ? t("syncing") : t("syncNow")}
          </Button>
          {/* Short videos (PHO-7): off by default, since clips take far more disk than photos. */}
          <div className="mt-2 flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col">
              <span id={`${videosId}-title`} className="text-body font-semibold">
                {t("videos")}
              </span>
              <span id={`${videosId}-description`} className="text-caption text-text-muted">
                {t("videosHint")}
              </span>
              {current.videos && current.skippedVideos > 0 && (
                <span className="text-caption text-text-muted">
                  {t("videosSkipped", { count: current.skippedVideos })}
                </span>
              )}
            </div>
            <Switch
              aria-labelledby={`${videosId}-title`}
              aria-describedby={`${videosId}-description`}
              checked={setVideos.isPending ? setVideos.variables.videos : current.videos}
              disabled={setVideos.isPending}
              onCheckedChange={(videos) => {
                setFailure(null);
                setVideos.mutateAsync({ videos }).catch((error: unknown) => {
                  setFailure(failureOf(error));
                });
              }}
            />
          </div>
          {/* Where relatives' approved uploads go (PHO-8): one of the chosen albums, which the sync brings them back from. */}
          <SelectField
            label={t("uploadsAlbum")}
            description={t("uploadsAlbumHint")}
            value={current.uploadsAlbumId ?? "none"}
            disabled={setUploadsAlbum.isPending}
            options={[
              { value: "none", label: t("uploadsAlbumNone") },
              ...(albums.data ?? []).flatMap((album) =>
                album.albumId === null ? [] : [{ value: album.albumId, label: album.name }],
              ),
            ]}
            onValueChange={(value) => {
              setFailure(null);
              setUploadsAlbum
                .mutateAsync({ uploadsAlbumId: value === "none" ? null : value })
                .catch((error: unknown) => {
                  setFailure(failureOf(error));
                });
            }}
          />
        </div>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label={t("address")}
          description={t("addressHint")}
          value={shownAddress}
          inputMode="url"
          autoComplete="off"
          onChange={(event) => {
            setAddress(event.target.value);
          }}
        />
        <TextField
          label={t("apiKey")}
          description={connected ? t("apiKeyKeep") : t("apiKeyHint")}
          type="password"
          value={apiKey}
          autoComplete="off"
          onChange={(event) => {
            setApiKey(event.target.value);
          }}
        />
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" pending={connect.isPending} disabled={shownAddress.trim() === ""}>
            {connect.isPending ? t("saving") : t("save")}
          </Button>
          {connected && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setConfirming(true);
              }}
            >
              {t("disconnect")}
            </Button>
          )}
        </div>
      </form>
      {connected && (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-semibold">{t("albumsTitle")}</h3>
          <p className="text-caption text-text-muted">{t("albumsHint")}</p>
          {albums.isError ? (
            <p role="alert" className="text-body text-member-coral-ink">
              {t(`failures.${failureOf(albums.error)}`)}
            </p>
          ) : (
            albums.data !== undefined && (
              <ImmichAlbumChooser
                albums={albums.data}
                disabled={choose.isPending}
                onChange={(id, chosen) => {
                  choose.mutate({ id, chosen });
                }}
              />
            )
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("confirmTitle")}
        description={t("confirmDescription")}
        confirmLabel={t("disconnect")}
        onConfirm={async () => {
          await disconnect.mutateAsync({});
          setAddress(null);
          setApiKey("");
        }}
      />
    </SettingsSection>
  );
}
