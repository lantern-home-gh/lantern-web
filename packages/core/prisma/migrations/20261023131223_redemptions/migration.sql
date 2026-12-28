-- Migration: Redemptions: members' requests for rewards, and adults' answers

-- CreateEnum
CREATE TYPE "redemption_status" AS ENUM ('requested', 'approved', 'denied', 'fulfilled');

-- CreateTable
CREATE TABLE "redemption" (
    "id" UUID NOT NULL,
    "reward_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "status" "redemption_status" NOT NULL DEFAULT 'requested',
    "cost" INTEGER NOT NULL,
    "requested_by" VARCHAR(80) NOT NULL,
    "decided_by_member_id" UUID,
    "decided_at" TIMESTAMPTZ(3),
    "fulfilled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "redemption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "redemption_status_created_at_idx" ON "redemption"("status", "created_at");

-- CreateIndex
CREATE INDEX "redemption_member_id_reward_id_idx" ON "redemption"("member_id", "reward_id");

-- AddForeignKey
ALTER TABLE "redemption" ADD CONSTRAINT "redemption_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "reward"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redemption" ADD CONSTRAINT "redemption_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "redemption" ADD CONSTRAINT "redemption_decided_by_member_id_fkey" FOREIGN KEY ("decided_by_member_id") REFERENCES "member"("id") ON DELETE SET NULL ON UPDATE CASCADE;
