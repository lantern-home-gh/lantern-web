-- Migration: Keyword rules that assign members to events (CAL-2): member_rule and member_rule_member.

-- CreateEnum
CREATE TYPE "member_rule_match" AS ENUM ('contains', 'regex');

-- CreateTable
CREATE TABLE "member_rule" (
    "id" UUID NOT NULL,
    "pattern" TEXT NOT NULL,
    "match_type" "member_rule_match" NOT NULL,
    "priority" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "member_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_rule_member" (
    "rule_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "member_rule_member_pkey" PRIMARY KEY ("rule_id","member_id")
);

-- CreateIndex
CREATE INDEX "member_rule_priority_idx" ON "member_rule"("priority");

-- CreateIndex
CREATE INDEX "member_rule_member_member_id_idx" ON "member_rule_member"("member_id");

-- AddForeignKey
ALTER TABLE "member_rule_member" ADD CONSTRAINT "member_rule_member_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "member_rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_rule_member" ADD CONSTRAINT "member_rule_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;
