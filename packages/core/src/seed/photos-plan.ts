// photos-plan.ts: the demo household's photo library: captioned family photos drawn as placeholders, when each was
// taken and added, and three albums.

// The library is as an earlier Immich sync would have left it (SET-3): Immich photos in chosen Immich albums, every
// photo in at least one, with made-up Immich ids. The demo has no connection, so no sync runs; once an admin connects a
// real server, its first sync unchooses the albums, since its album list lacks them, and their photos leave.

import type { Temporal } from "@app/shared";
import { demoId } from "./plan";

/** A library photo in the demo. Its picture is a placeholder drawn from its caption, so each looks its own. */
export interface DemoPhoto {
  readonly id: string;
  /** Its made-up Immich asset id. */
  readonly assetId: string;
  readonly caption: string;
  /** When it was taken: a day before the seed's today, at 10:00 on the household's clock. */
  readonly takenOn: Temporal.PlainDate;
  /** When it was added; within 30 days puts it in Recently added. */
  readonly addedOn: Temporal.PlainDate;
  readonly portrait: boolean;
}

/** The demo's library: its photos and albums. */
export interface DemoLibrary {
  readonly photos: readonly DemoPhoto[];
  readonly albums: readonly DemoAlbum[];
}

/** A demo album: its photos. */
export interface DemoAlbum {
  readonly id: string;
  /** Its made-up Immich album id. */
  readonly immichAlbumId: string;
  readonly name: string;
  readonly photoIds: readonly string[];
}

/**
 * The demo's photos and albums, dated back from today.
 *
 * @param today - The seed's today.
 * @returns The photos, newest taken first, and the albums.
 */
export function demoLibrary(today: Temporal.PlainDate): DemoLibrary {
  // Library photos number from 101, after the recipes' photos (kind 9).
  const photo = (
    n: number,
    caption: string,
    takenDaysAgo: number,
    addedDaysAgo: number,
    portrait = false,
  ): DemoPhoto => ({
    id: demoId(9, 100 + n),
    assetId: demoId(24, n),
    caption,
    takenOn: today.subtract({ days: takenDaysAgo }),
    addedOn: today.subtract({ days: addedDaysAgo }),
    portrait,
  });
  const photos = [
    photo(1, "Maya's first goal of the season", 2, 2),
    photo(2, "Pancake Sunday", 4, 4),
    photo(3, "Leo and the giant pumpkin", 9, 8, true),
    photo(4, "Grandma's roses are out", 12, 11, true),
    photo(5, "First day of school", 20, 19),
    photo(6, "Sunset over the lake", 48, 45),
    photo(7, "Tent up before the rain", 49, 45),
    photo(8, "Marshmallows on the campfire", 49, 45, true),
    photo(9, "Fishing off the jetty", 50, 45),
    photo(10, "Leo's birthday candles", 120, 118),
    photo(11, "Snow day sledding", 260, 255),
    photo(12, "Beach picnic", 300, 290),
  ];
  const id = (n: number) => demoId(9, 100 + n);
  return {
    photos,
    albums: [
      {
        id: demoId(22, 1),
        immichAlbumId: demoId(23, 1),
        name: "Camping trip",
        photoIds: [id(6), id(7), id(8), id(9)],
      },
      {
        id: demoId(22, 2),
        immichAlbumId: demoId(23, 2),
        name: "For Grandma Rose",
        photoIds: [id(1), id(3), id(5), id(10)],
      },
      {
        id: demoId(22, 3),
        immichAlbumId: demoId(23, 3),
        name: "Around the house",
        photoIds: [id(2), id(4), id(11), id(12)],
      },
    ],
  };
}
