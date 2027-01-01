// photos-card.tsx: Home's photos card: a slideshow of the recently added photos with their captions, or that there are
// none yet. Its title opens Photos.
"use client";

import { RECENTLY_ADDED } from "@app/shared";
import { useTranslations } from "next-intl";
import { DashboardCard } from "@/components/dashboard";
import { Bone, LoadingSkeleton } from "@/components/loading-skeletons";
import { DashboardSlideshow } from "@/components/photos/dashboard-slideshow";
import type { Surface } from "@/lib/navigation";
import { useNewestPhotos } from "@/lib/queries";
import { cardPath } from "./cards";
import { cardPhotos, showablePhotos } from "./photo-choice";

/**
 * The photos card (DASH-1): a slideshow to the card's edges of Recently added's photos, latest added first, or the
 * library's newest while nothing was added lately (`cardPhotos`); photos added since join its next pass (#713). Photos
 * belong to no member, so a display's header chips don't narrow it. Photos come from the household's Immich albums, so
 * the card offers nothing to add.
 *
 * @param props - The surface.
 * @param props.surface - The app or a display; both have a Photos screen, which the title opens.
 */
export function PhotosCard({ surface }: { readonly surface: Surface }) {
  const t = useTranslations("app.home.photos");
  const cards = useTranslations("app.home.cards");
  const recent = useNewestPhotos(RECENTLY_ADDED, "added");
  // The library is read only once Recently added turns out to have nothing to show, or can't be read at all. A refetch
  // that fails while Recently added's photos are kept (offline, say) leaves them on screen rather than turning to the
  // library.
  const fallback =
    recent.data === undefined ? recent.isError : showablePhotos(recent.data.photos).length === 0;
  const library = useNewestPhotos(null, "taken", fallback);
  const photos = cardPhotos(recent.data?.photos, fallback ? library.data?.photos : undefined);
  // A skeleton until the photos are read, so the card doesn't say there are none and then show one.
  const reading = recent.isPending || (fallback && library.isPending);
  return (
    <DashboardCard
      title={cards("photos")}
      href={cardPath(surface, "photos")}
      bleed={reading || photos.length > 0}
    >
      {reading ? (
        // The slideshow's square frame, pulsing until the photos are read.
        <LoadingSkeleton
          label={t("loading")}
          className="home-fill aspect-square max-h-[70dvh] w-full"
        >
          <Bone className="min-h-0 w-full flex-1 rounded-none" />
        </LoadingSkeleton>
      ) : photos.length === 0 ? (
        <p className="text-body text-text-muted">{t("empty")}</p>
      ) : (
        <DashboardSlideshow
          photos={photos}
          label={t("slideshow")}
          keepAhead={surface === "display"}
        />
      )}
    </DashboardCard>
  );
}
