-- Migration: Household settings columns, members and their PINs, the audit log, and the setup token

-- CreateEnum
CREATE TYPE "audit_actor" AS ENUM ('user', 'device', 'system');

-- CreateEnum
CREATE TYPE "time_format" AS ENUM ('h12', 'h24');

-- CreateEnum
CREATE TYPE "units" AS ENUM ('metric', 'imperial');

-- CreateEnum
CREATE TYPE "member_role" AS ENUM ('admin', 'adult', 'child', 'contributor');

-- CreateEnum
CREATE TYPE "member_color" AS ENUM ('coral', 'tangerine', 'sunflower', 'lime', 'mint', 'teal', 'sky', 'periwinkle', 'lavender', 'orchid', 'rose', 'slate');

-- AlterTable
ALTER TABLE "household" ADD COLUMN     "lat" DOUBLE PRECISION,
ADD COLUMN     "locale" TEXT NOT NULL DEFAULT 'en',
ADD COLUMN     "location_label" TEXT,
ADD COLUMN     "lon" DOUBLE PRECISION,
ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "singleton" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "time_format" "time_format" NOT NULL DEFAULT 'h12',
ADD COLUMN     "units" "units" NOT NULL DEFAULT 'metric',
ADD COLUMN     "week_start" SMALLINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "audit_log" (
    "id" UUID NOT NULL,
    "actor" "audit_actor" NOT NULL,
    "actor_id" TEXT,
    "member_id" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entity_id" TEXT,
    "diff" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "color" "member_color" NOT NULL,
    "avatar_emoji" TEXT,
    "role" "member_role" NOT NULL,
    "birthday" DATE,
    "user_id" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_pin" (
    "member_id" UUID NOT NULL,
    "pin_hash" TEXT NOT NULL,
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_pin_pkey" PRIMARY KEY ("member_id")
);

-- CreateTable
CREATE TABLE "setup_token" (
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "token_hash" TEXT NOT NULL,
    "token_encrypted" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "setup_token_pkey" PRIMARY KEY ("singleton")
);

-- CreateIndex
CREATE INDEX "audit_log_entity_entity_id_idx" ON "audit_log"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "member_user_id_key" ON "member"("user_id");

-- CreateIndex
CREATE INDEX "member_active_sort_order_idx" ON "member"("active", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "household_singleton_key" ON "household"("singleton");

-- AddForeignKey
ALTER TABLE "member" ADD CONSTRAINT "member_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_pin" ADD CONSTRAINT "member_pin_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
