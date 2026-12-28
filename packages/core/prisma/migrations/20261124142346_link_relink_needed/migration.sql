-- Migration: link.relink_needed_at: when this household's signing key was replaced after a restore under another APP_SECRET_KEY, so the link waits for an admin to link again (#1938)

-- AlterTable
ALTER TABLE "link" ADD COLUMN     "relink_needed_at" TIMESTAMPTZ(3);
