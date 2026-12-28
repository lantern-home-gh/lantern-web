-- Migration: Outbound feeds (CAL-12): outbound_feed and outbound_feed_member, the link's token stored hashed.

-- CreateTable
CREATE TABLE "outbound_feed" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "family" BOOLEAN NOT NULL DEFAULT true,
    "include_imported" BOOLEAN NOT NULL DEFAULT false,
    "include_notes" BOOLEAN NOT NULL DEFAULT false,
    "token_hash" TEXT NOT NULL,
    "created_by_member_id" UUID,
    "last_fetched_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "outbound_feed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "outbound_feed_member" (
    "feed_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "outbound_feed_member_pkey" PRIMARY KEY ("feed_id","member_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "outbound_feed_token_hash_key" ON "outbound_feed"("token_hash");

-- CreateIndex
CREATE INDEX "outbound_feed_member_member_id_idx" ON "outbound_feed_member"("member_id");

-- AddForeignKey
ALTER TABLE "outbound_feed" ADD CONSTRAINT "outbound_feed_created_by_member_id_fkey" FOREIGN KEY ("created_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_feed_member" ADD CONSTRAINT "outbound_feed_member_feed_id_fkey" FOREIGN KEY ("feed_id") REFERENCES "outbound_feed"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "outbound_feed_member" ADD CONSTRAINT "outbound_feed_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
