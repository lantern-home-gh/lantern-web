-- Migration: The household's email inbox: the one IMAP mailbox an admin connects (EML-1), its app password encrypted, and how far the watcher has read it.

-- CreateEnum
CREATE TYPE "inbox_security" AS ENUM ('tls', 'starttls', 'none');

-- CreateTable
CREATE TABLE "inbox_mailbox" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "host" VARCHAR(253) NOT NULL,
    "port" INTEGER NOT NULL,
    "security" "inbox_security" NOT NULL,
    "username" VARCHAR(320) NOT NULL,
    "password_encrypted" TEXT NOT NULL,
    "folder" VARCHAR(200) NOT NULL DEFAULT 'INBOX',
    "extra_senders" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "uid_validity" BIGINT NOT NULL,
    "last_uid" BIGINT NOT NULL,
    "last_checked_at" TIMESTAMPTZ(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "inbox_mailbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "inbox_mailbox_singleton_key" ON "inbox_mailbox"("singleton");
