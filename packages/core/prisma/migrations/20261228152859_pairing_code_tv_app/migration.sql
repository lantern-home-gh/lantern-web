-- Migration: DSP-11: Whether a pairing code was asked for by the Google TV app, so approval starts its display in No touch

-- AlterTable
ALTER TABLE "pairing_code" ADD COLUMN     "tv_app" BOOLEAN NOT NULL DEFAULT false;
