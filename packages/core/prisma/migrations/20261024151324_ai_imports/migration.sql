-- Migration: AI imports (AI-2): the material, the model's proposals, and where each stands.

-- CreateEnum
CREATE TYPE "ai_import_input" AS ENUM ('text', 'email', 'pdf', 'image');

-- CreateEnum
CREATE TYPE "ai_import_status" AS ENUM ('queued', 'running', 'ready', 'failed', 'applied');

-- CreateTable
CREATE TABLE "ai_import" (
    "id" UUID NOT NULL,
    "input_type" "ai_import_input" NOT NULL,
    "input" TEXT NOT NULL,
    "status" "ai_import_status" NOT NULL DEFAULT 'queued',
    "proposals" JSONB,
    "error_code" VARCHAR(40),
    "started_by_member_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ai_import_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_import_created_at_idx" ON "ai_import"("created_at");
