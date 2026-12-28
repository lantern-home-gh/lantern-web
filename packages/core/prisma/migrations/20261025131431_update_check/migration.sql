-- Migration: The opt-in update check's answer: the latest release read, and when (OPS-4).

-- CreateTable
CREATE TABLE "update_check" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "url" TEXT NOT NULL,
    "version" TEXT,
    "name" TEXT,
    "notes" TEXT,
    "page_url" TEXT,
    "published_at" TIMESTAMPTZ(3),
    "checked_at" TIMESTAMPTZ(3),
    "error_code" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "update_check_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "update_check_singleton_key" ON "update_check"("singleton");
