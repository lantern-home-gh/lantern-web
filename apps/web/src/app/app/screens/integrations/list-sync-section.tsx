// list-sync-section.tsx: Settings → Integrations → List sync: each Lantern list mirrored into another service, with its
// last run and error, Sync now, and Remove; and the form that tests a service and adds a sync into one of its lists.
"use client";

import {
  ApiError,
  LIST_SYNC_SERVICES,
  type ListSyncService,
  type RemoteListChoice,
  type Temporal,
} from "@app/shared";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { ListSyncRow } from "@/components/list-sync/list-sync-row";
import { SelectField } from "@/components/select-field";
import { SettingsSection } from "@/components/settings-section";
import { TextField } from "@/components/text-field";
import { Button } from "@/components/ui/button";
import { useListBoard, useListSyncs } from "@/lib/queries";
import { ConfirmDialog } from "../family/dialogs";
import {
  useAddListSync,
  useRemoveListSync,
  useSyncListNow,
  useTestListSync,
} from "./list-sync-writes";

/** The failures the section can show in words, by the problem's code; anything else is `failed`. */
const KNOWN_FAILURES = [
  "sync_unreachable",
  "sync_unauthorized",
  "sync_not_found",
  "sync_bad_response",
  "sync_exists",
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
 * The section (LST-6), admins only, as the rest of Integrations. It says plainly that the mirror goes one way. A token is
 * a password field, never filled from the server, which never sends it back; adding a sync is Test first, which lists
 * the service's lists, then a choice of one of them and of a Lantern list.
 *
 * @param props - How to word a time.
 * @param props.ago - A past instant in words, such as "5 minutes ago".
 * @returns The section.
 */
export function ListSyncSection({ ago }: { readonly ago: (instant: Temporal.Instant) => string }) {
  const t = useTranslations("app.integrations.listSync");
  const syncs = useListSyncs(true);
  const board = useListBoard();
  const test = useTestListSync();
  const add = useAddListSync();
  const remove = useRemoveListSync();
  const syncNow = useSyncListNow();
  const [service, setService] = useState<ListSyncService>("home_assistant");
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  // The service's lists once a test has passed; a change to the connection asks for another test.
  const [remoteLists, setRemoteLists] = useState<readonly RemoteListChoice[] | null>(null);
  const [remoteListId, setRemoteListId] = useState("");
  const [listId, setListId] = useState("");
  const [failure, setFailure] = useState<Failure | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const lists = board.data ?? [];
  const listName = (id: string) => lists.find((list) => list.id === id)?.name ?? t("deletedList");
  const changed = (apply: () => void) => {
    apply();
    setRemoteLists(null);
    setFailure(null);
  };
  const connection = { service, address: address.trim(), token: token.trim() };

  return (
    <SettingsSection title={t("title")} description={t("description")}>
      <p className="text-body text-text-muted">{t("oneWay")}</p>
      {syncs.data !== undefined && syncs.data.length > 0 && (
        <ul aria-label={t("title")} className="flex flex-col divide-y">
          {syncs.data.map((sync) => {
            const title = t("syncTitle", {
              list: listName(sync.listId),
              remote: sync.remoteListName,
              service: t(`services.${sync.service}`),
            });
            const status =
              sync.errorCode !== null
                ? t(`failures.${sync.errorCode}`)
                : sync.lastSyncedAt === null
                  ? t("notYet")
                  : t("synced", { when: ago(sync.lastSyncedAt) });
            return (
              <ListSyncRow
                key={sync.id}
                title={title}
                status={status}
                failing={sync.errorCode !== null}
                syncing={sync.syncing || (syncNow.isPending && syncNow.variables.id === sync.id)}
                labels={{
                  syncNow: t("syncNow"),
                  syncing: t("syncing"),
                  remove: t("remove"),
                  syncNowFor: t("syncNowFor", { title }),
                  syncingFor: t("syncingFor", { title }),
                  removeFor: t("removeFor", { title }),
                }}
                onSyncNow={() => {
                  syncNow.mutate({ id: sync.id });
                }}
                onRemove={() => {
                  setRemoving(sync.id);
                }}
              />
            );
          })}
        </ul>
      )}
      <form
        className="flex flex-col gap-3"
        aria-label={t("addTitle")}
        onSubmit={(event) => {
          event.preventDefault();
          setFailure(null);
          if (remoteLists === null) {
            test
              .mutateAsync(connection)
              .then(({ lists: found }) => {
                setRemoteLists(found);
                setRemoteListId(found[0]?.id ?? "");
                setListId((chosen) => (chosen === "" ? (lists[0]?.id ?? "") : chosen));
              })
              .catch((error: unknown) => {
                setFailure(failureOf(error));
              });
            return;
          }
          add
            .mutateAsync({ ...connection, listId, remoteListId })
            .then(() => {
              setAddress("");
              setToken("");
              setRemoteLists(null);
            })
            .catch((error: unknown) => {
              setFailure(failureOf(error));
            });
        }}
      >
        <h3 className="text-body font-semibold">{t("addTitle")}</h3>
        <SelectField
          label={t("service")}
          value={service}
          onValueChange={(value) => {
            changed(() => {
              setService(value);
            });
          }}
          options={LIST_SYNC_SERVICES.map((value) => ({
            value,
            label: t(`services.${value}`),
          }))}
        />
        <TextField
          label={t("address")}
          description={t(`addressHints.${service}`)}
          value={address}
          inputMode="url"
          autoComplete="off"
          onChange={(event) => {
            changed(() => {
              setAddress(event.target.value);
            });
          }}
        />
        <TextField
          label={t("token")}
          description={t(`tokenHints.${service}`)}
          type="password"
          value={token}
          autoComplete="off"
          onChange={(event) => {
            changed(() => {
              setToken(event.target.value);
            });
          }}
        />
        {remoteLists !== null &&
          (remoteLists.length === 0 ? (
            <p className="text-body text-text-muted">{t("noRemoteLists")}</p>
          ) : (
            <>
              <SelectField
                label={t("remoteList", { service: t(`services.${service}`) })}
                description={t("remoteListHint")}
                value={remoteListId}
                onValueChange={setRemoteListId}
                options={remoteLists.map((list) => ({ value: list.id, label: list.name }))}
              />
              <SelectField
                label={t("list")}
                value={listId}
                onValueChange={setListId}
                options={lists.map((list) => ({ value: list.id, label: list.name }))}
              />
            </>
          ))}
        {failure !== null && (
          <p role="alert" className="text-body text-member-coral-ink">
            {t(`failures.${failure}`)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          {remoteLists === null ? (
            <Button
              type="submit"
              pending={test.isPending}
              disabled={connection.address === "" || connection.token === ""}
            >
              {test.isPending ? t("testing") : t("test")}
            </Button>
          ) : (
            <Button
              type="submit"
              pending={add.isPending}
              disabled={remoteListId === "" || listId === ""}
            >
              {add.isPending ? t("adding") : t("add")}
            </Button>
          )}
        </div>
      </form>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={t("confirmTitle")}
        description={t("confirmDescription")}
        confirmLabel={t("remove")}
        onConfirm={async () => {
          if (removing !== null) await remove.mutateAsync({ id: removing });
        }}
      />
    </SettingsSection>
  );
}
