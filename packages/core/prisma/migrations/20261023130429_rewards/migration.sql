-- Migration: The reward catalog: rewards and the members each is for

-- CreateTable
CREATE TABLE "reward" (
    "id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "emoji" TEXT,
    "photo_id" UUID,
    "cost" INTEGER NOT NULL,
    "quantity_remaining" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reward_member" (
    "reward_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "reward_member_pkey" PRIMARY KEY ("reward_id","member_id")
);

-- CreateIndex
CREATE INDEX "reward_member_member_id_idx" ON "reward_member"("member_id");

-- AddForeignKey
ALTER TABLE "reward" ADD CONSTRAINT "reward_photo_id_fkey" FOREIGN KEY ("photo_id") REFERENCES "photo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_member" ADD CONSTRAINT "reward_member_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "reward"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reward_member" ADD CONSTRAINT "reward_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: a reward costs something, and a limit can't go below zero, whatever a write sends; approving a
-- redemption takes one from the limit in the same transaction as the points (RWD-4).
ALTER TABLE "reward" ADD CONSTRAINT "reward_cost_check" CHECK ("cost" > 0);
ALTER TABLE "reward" ADD CONSTRAINT "reward_quantity_check" CHECK ("quantity_remaining" IS NULL OR "quantity_remaining" >= 0);
