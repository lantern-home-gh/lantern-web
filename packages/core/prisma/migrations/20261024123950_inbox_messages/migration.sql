-- Migration: Each message the inbox's watcher reads, and what was done with it (EML-4's log), one per Message-ID.

-- CreateEnum
CREATE TYPE "inbox_message_status" AS ENUM ('ignored', 'logged', 'invite', 'queued', 'failed');

-- CreateTable
CREATE TABLE "inbox_message" (
    "id" UUID NOT NULL,
    "message_id" VARCHAR(998) NOT NULL,
    "from_address" VARCHAR(320) NOT NULL,
    "subject" VARCHAR(998) NOT NULL DEFAULT '',
    "received_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "inbox_message_status" NOT NULL,
    "actions" JSONB NOT NULL DEFAULT '[]',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbox_message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inbox_message_message_id_key" ON "inbox_message"("message_id");
