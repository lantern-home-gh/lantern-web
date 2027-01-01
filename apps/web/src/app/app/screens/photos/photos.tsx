// photos.tsx: the Photos screen, in the app and on displays: album chips over a grid of the library's photos, newest
// first, each opening full screen, where adults hide it for good; new photos marked since this device last looked.

// In the app, adults and admins also see the photos relatives sent through upload links, waiting for them (PHO-8).
"use client";

import { nowInstant, type Photo } from "@app/shared";
import { EyeOffIcon, LinkIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AlbumChips } from "@/components/photos/album-chips";
import { LoadingTiles } from "@/components/loading-skeletons";
import { photoDay, photoDayFormat } from "@/components/photos/photo-day";
import { PhotoGrid } from "@/components/photos/photo-grid";
import { PhotoTile } from "@/components/photos/photo-tile";
import { PhotoViewer, type ViewerPhoto } from "@/components/photos/photo-viewer";
import { UploadQueue } from "@/components/photos/upload-queue";
import { besideOpen } from "@/components/photos/viewer-photo";
import { Button } from "@/components/ui/button";
import { useKeepAhead } from "@/lib/media-keeper";
import { navigate, screenPath, type Surface } from "@/lib/navigation";
import { useAlbums, useHousehold, usePhotos, useWaitingUploads } from "@/lib/queries";
import { focusTargetAfter } from "@/lib/use-focus-handoff";
import { usePlanOffers } from "@/lib/plan";
import { PlanOff } from "../plan-off";
import { ConfirmDialog } from "../family/dialogs";
import { albumAddress, isGoneAlbum } from "./album-address";
import { photosLayout } from "./grid-box";
import { useDecideUpload, useUpdatePhoto } from "./photo-writes";
import { isNewSince, markSeen, readSeen } from "./seen";

/**
 * The Photos screen, or, on a plan without photos, the notice saying they come with Lantern Full (HOST-1), shared by
 * the app and the display.
 *
 * @param props - As the library takes them.
 * @param props.surface - The app or a display.
 * @param props.canDelete - Whether this person may hide photos.
 * @param props.requestPin - On a display, asks an adult for their PIN before a write.
 * @param props.canDecide - Whether this person decides family uploads.
 */
export function PhotosScreen(props: {
  readonly surface: Surface;
  readonly canDelete?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly canDecide?: boolean;
}) {
  if (!usePlanOffers("photos")) return <PlanOff feature="photos" />;
  return <PhotosLibrary {...props} />;
}

/**
 * The screen (PHO-4). The album chosen is the address's `?album=`, so a reload or a shared link keeps it.
 *
 * @param props - Where it is shown, and who may hide photos.
 * @param props.surface - The app or a display.
 * @param props.canDelete - Whether photos can be hidden now (`records.delete`, a delete's right, since hiding deletes the
 *   photo's files): an adult or admin in the app, or a display while an adult's PIN is in force.
 * @param props.requestPin - On a display, asks for an adult's PIN, then runs what was asked for.
 * @param props.canDecide - Whether relatives' uploads can be approved or declined here (`approvals.decide`): an adult or
 *   admin, in the app only.
 *
 * Side effects: notes this visit in localStorage (`markSeen`), for the next one's new photos; on a display, fetches the
 * photos beside the open one into its storage (`useKeepAhead`).
 */
function PhotosLibrary({
  surface,
  canDelete = false,
  requestPin,
  canDecide = false,
}: {
  readonly surface: Surface;
  readonly canDelete?: boolean;
  readonly requestPin?: (then: () => void) => void;
  readonly canDecide?: boolean;
}) {
  const t = useTranslations("app.photos");
  const locale = useLocale();
  const params = useSearchParams();
  const album = params.get("album");
  const albums = useAlbums();
  const photos = usePhotos(album);
  const household = useHousehold();
  const update = useUpdatePhoto();
  const deciding = canDecide && surface === "app";
  const waiting = useWaitingUploads(deciding);
  const decide = useDecideUpload();
  const [decideFailed, setDecideFailed] = useState(false);
  const decideUpload = (id: string, decision: "approve" | "decline") => {
    setDecideFailed(false);
    decide.mutateAsync({ id, decision }).catch(() => {
      setDecideFailed(true);
    });
  };
  // When this device last looked, read once as this visit begins, so marks don't vanish while the screen is open. The
  // app's screens render only in the browser, after /me, so the initializer never runs on the server.
  const [seen] = useState(readSeen);
  useEffect(() => {
    markSeen(nowInstant());
  }, []);
  // The open photo by id, not by place: a refetch after a sync adds photos above it, and another adult hiding one shifts
  // the rest, so a kept place would show another photo (#1375).
  const [open, setOpen] = useState<string | null>(null);
  // The box around the grid: its own scroll box on a display, which the look-ahead for the next page watches, and in the
  // app a plain box, the frame doing the scrolling (`photosLayout`); either way where the focus finds a tile.
  const scrollRef = useRef<HTMLDivElement>(null);
  // The photo whose hiding waits for the answer to "Hide this photo?".
  const [hiding, setHiding] = useState<string | null>(null);
  // The photo being hidden, with the library's order before, so the focus can go to the tile beside its own once the
  // viewer and the question close: the tile that opened the viewer leaves with the photo (#1397).
  const hiddenRef = useRef<{ readonly before: readonly string[]; readonly id: string } | null>(
    null,
  );
  const headingRef = useRef<HTMLHeadingElement>(null);
  const besideHidden = () => {
    const hidden = hiddenRef.current;
    if (hidden === null) return null;
    const grid = scrollRef.current;
    // No tile left: the grid has gone for the empty library's words, and the heading takes the focus.
    return (
      (grid === null ? null : focusTargetAfter(grid, hidden.before, hidden.id)) ??
      headingRef.current
    );
  };

  // The library leaves hidden photos out (#1209); a cache saved before that can still hold an adult's.
  const library = (photos.data?.pages.flatMap((page) => page.photos) ?? []).filter(
    (photo) => !photo.hidden,
  );
  const viewable = (photo: Photo) => photo.status === "ready" && photo.displayUrl !== null;
  const shown = library.filter(viewable);
  const dayFormat = photoDayFormat(locale, household.data?.timezone ?? "UTC");
  // The line under the caption, and the name of a tile without one: the day it was taken, or else added.
  const credit = (photo: Photo) => photoDay(photo, dayFormat);
  const viewer: ViewerPhoto[] = shown.map((photo) => ({
    id: photo.id,
    displayUrl: photo.displayUrl ?? "",
    clipUrl: photo.clipUrl,
    width: photo.width ?? 1600,
    height: photo.height ?? 1200,
    caption: photo.caption,
    credit: credit(photo),
  }));
  // The open photo is the viewer's own to fetch, and mustn't go to make room for the ones beside it.
  useKeepAhead(
    surface === "display" ? "viewer" : undefined,
    besideOpen(viewer, open),
    viewer.filter((photo) => photo.id === open).map((photo) => photo.displayUrl),
  );
  // Hiding is an adult's; a display asks for a PIN first (MEM-1).
  const mayManage = canDelete || requestPin !== undefined;
  const guarded = (run: () => void) => {
    if (canDelete) run();
    else requestPin?.(run);
  };
  const selectAlbum = (id: string | null) => {
    navigate(albumAddress(screenPath(surface, "photos"), params.toString(), id), {
      replace: true,
    });
  };
  // An album that isn't there any more answers 404: rather than call it empty, the screen goes back to every photo and
  // says so (#1407). The id keeps one toast, should the effect run again before the address changes.
  const albumGone = isGoneAlbum(album, photos.error);
  useEffect(() => {
    if (!albumGone) return;
    toast(t("albumGone"), { id: "album-gone" });
    navigate(albumAddress(screenPath(surface, "photos"), params.toString(), null), {
      replace: true,
    });
  }, [albumGone, t, surface, params]);

  // In the app the frame scrolls the screen to its foot, under the bottom bar; on a display the grid scrolls (#1782).
  const layout = photosLayout(surface);

  return (
    <div className={layout.screen}>
      <div className="flex flex-wrap items-center gap-2">
        {/* Takes the focus once the contributor's welcome closes (SET-6), so it isn't lost with the dialog. */}
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="rounded-sm text-title outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("title")}
        </h1>
        {deciding && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() => {
              navigate(screenPath("app", "photos", "links"));
            }}
          >
            <LinkIcon data-icon="inline-start" />
            {t("links.open")}
          </Button>
        )}
      </div>
      {deciding && (
        <UploadQueue
          uploads={waiting.data ?? []}
          // NOTE: the app's own address; inside the mobile app, whose images can't send its token, the preview falls
          // back to a placeholder, and approving still works.
          previewUrl={(upload) => `/api/v1/uploads/${upload.id}/file`}
          busy={decide.isPending}
          onApprove={(upload) => {
            decideUpload(upload.id, "approve");
          }}
          onDecline={(upload) => {
            decideUpload(upload.id, "decline");
          }}
        />
      )}
      {decideFailed && (
        <p role="alert" className="text-body text-member-coral-ink">
          {t("uploads.failed")}
        </p>
      )}
      <AlbumChips albums={albums.data ?? []} selected={album} onSelect={selectAlbum} />
      {albumGone ? null : photos.isPending ? (
        <LoadingTiles label={t("loading")} />
      ) : library.length === 0 ? (
        <p className="text-body text-text-muted">{album === null ? t("empty") : t("emptyAlbum")}</p>
      ) : (
        <div ref={scrollRef} className={layout.grid}>
          <PhotoGrid
            label={t("title")}
            photos={library}
            keyOf={(photo) => photo.id}
            // In the app the grid scrolls with the frame, its nearest scroll box, which the grid finds itself.
            {...(surface === "display" ? { scrollRef } : {})}
            hasMore={photos.hasNextPage}
            onEnd={() => {
              if (!photos.isFetchingNextPage) void photos.fetchNextPage();
            }}
            tile={(photo) => (
              <PhotoTile
                thumbUrl={photo.thumbUrl}
                caption={photo.caption}
                day={credit(photo)}
                status={photo.status}
                error={photo.error}
                isNew={isNewSince(photo.createdAt, seen)}
                durationMs={photo.kind === "video" ? photo.durationMs : null}
                onOpen={
                  viewable(photo)
                    ? () => {
                        hiddenRef.current = null;
                        setOpen(photo.id);
                      }
                    : undefined
                }
              />
            )}
          />
        </div>
      )}
      <PhotoViewer
        photos={viewer}
        photoId={open}
        onPhotoChange={setOpen}
        // Closed by hiding its photo, the viewer can't hand the focus back to that photo's tile.
        finalFocus={() => besideHidden() ?? true}
        actions={
          mayManage
            ? (entry) => (
                <Button
                  variant="outline"
                  onClick={() => {
                    guarded(() => {
                      setHiding(entry.id);
                    });
                  }}
                >
                  <EyeOffIcon />
                  {t("hide")}
                </Button>
              )
            : undefined
        }
      />
      {/* Hiding deletes the photo's files, so it can't be undone in Lantern: it asks first (#1209). */}
      <ConfirmDialog
        open={hiding !== null}
        onOpenChange={(next) => {
          if (!next) setHiding(null);
        }}
        title={t("hideTitle")}
        description={t("hideDescription")}
        confirmLabel={t("hide")}
        focusAfterConfirm={besideHidden}
        onConfirm={async () => {
          if (hiding === null) return;
          // Noted before the write, since its refetch can close the viewer before the write's answer is in.
          hiddenRef.current = { before: library.map((photo) => photo.id), id: hiding };
          try {
            await update.mutateAsync({ id: hiding, body: { hidden: true } });
          } catch (error) {
            hiddenRef.current = null;
            throw error;
          }
          setOpen(null);
        }}
      />
    </div>
  );
}
