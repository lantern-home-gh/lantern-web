-- Migration: Each reminder sent to a browser, so none goes twice

-- CreateEnum
CREATE TYPE "reminder_kind" AS ENUM ('event', 'chore');

-- CreateTable
CREATE TABLE "push_reminder" (
    "id" UUID NOT NULL,
    "subscription_id" UUID NOT NULL,
    "kind" "reminder_kind" NOT NULL,
    "ref_key" VARCHAR(200) NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "push_reminder_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "push_reminder_sent_at_idx" ON "push_reminder"("sent_at");

-- CreateIndex
CREATE UNIQUE INDEX "push_reminder_subscription_id_kind_ref_key_key" ON "push_reminder"("subscription_id", "kind", "ref_key");

-- AddForeignKey
ALTER TABLE "push_reminder" ADD CONSTRAINT "push_reminder_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "push_subscription"("id") ON DELETE CASCADE ON UPDATE CASCADE;
