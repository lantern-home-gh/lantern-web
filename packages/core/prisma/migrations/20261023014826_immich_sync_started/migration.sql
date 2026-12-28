-- Migration: Adds immich_server.sync_started_at: when the sync under way started, so bringing the next sync forward never starts a second at once.

-- AlterTable
ALTER TABLE "immich_server" ADD COLUMN     "sync_started_at" TIMESTAMPTZ(3);
