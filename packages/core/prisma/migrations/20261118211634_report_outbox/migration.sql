-- Migration: Usage and error reports waiting to be sent, and the sender's state (TEL-3)

-- CreateTable
CREATE TABLE "report_outbox" (
    "id" BIGSERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "body" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "report_sender" (
    "id" UUID NOT NULL,
    "singleton" BOOLEAN NOT NULL DEFAULT true,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "error_code" TEXT,
    "next_attempt_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "report_sender_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "report_outbox_created_at_idx" ON "report_outbox"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "report_sender_singleton_key" ON "report_sender"("singleton");
