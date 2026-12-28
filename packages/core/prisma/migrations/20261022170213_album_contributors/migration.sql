-- Migration: Albums shared with contributors: album_contributor, one row per album and contributor.

-- CreateTable
CREATE TABLE "album_contributor" (
    "album_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "album_contributor_pkey" PRIMARY KEY ("album_id","member_id")
);

-- CreateIndex
CREATE INDEX "album_contributor_member_id_idx" ON "album_contributor"("member_id");

-- AddForeignKey
ALTER TABLE "album_contributor" ADD CONSTRAINT "album_contributor_album_id_fkey" FOREIGN KEY ("album_id") REFERENCES "album"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "album_contributor" ADD CONSTRAINT "album_contributor_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
