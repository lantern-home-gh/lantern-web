-- Migration: The duplicate products check's state (AI-7, #1103)

-- CreateTable
CREATE TABLE "duplicate_check" (
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "checked_at" TIMESTAMPTZ(3),
    "attempted_at" TIMESTAMPTZ(3),
    "error_code" VARCHAR(64),

    CONSTRAINT "duplicate_check_pkey" PRIMARY KEY ("singleton")
);

-- One row at most.
ALTER TABLE "duplicate_check" ADD CONSTRAINT "duplicate_check_singleton" CHECK ("singleton");
