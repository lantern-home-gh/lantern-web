-- Migration: Importing a recipe box (MEAL-3): one row per import of a Mealie or Tandoor box, run by the worker with its progress.

-- CreateEnum
CREATE TYPE "recipe_box_service" AS ENUM ('mealie', 'tandoor');

-- CreateEnum
CREATE TYPE "recipe_box_import_status" AS ENUM ('queued', 'running', 'done', 'failed');

-- CreateTable
CREATE TABLE "recipe_box_import" (
    "id" UUID NOT NULL,
    "service" "recipe_box_service" NOT NULL,
    "address" VARCHAR(2048) NOT NULL,
    "token_encrypted" TEXT,
    "recipe_ids" JSONB,
    "status" "recipe_box_import_status" NOT NULL DEFAULT 'queued',
    "total" INTEGER NOT NULL DEFAULT 0,
    "imported" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "started_by_user_id" TEXT NOT NULL,
    "started_by_member_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recipe_box_import_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "recipe_box_import_created_at_idx" ON "recipe_box_import"("created_at");
