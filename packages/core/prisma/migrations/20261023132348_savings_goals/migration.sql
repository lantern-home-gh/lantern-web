-- Migration: Savings goals: the reward each member is saving for

-- CreateTable
CREATE TABLE "savings_goal" (
    "member_id" UUID NOT NULL,
    "reward_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "savings_goal_pkey" PRIMARY KEY ("member_id")
);

-- CreateIndex
CREATE INDEX "savings_goal_reward_id_idx" ON "savings_goal"("reward_id");

-- AddForeignKey
ALTER TABLE "savings_goal" ADD CONSTRAINT "savings_goal_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "savings_goal" ADD CONSTRAINT "savings_goal_reward_id_fkey" FOREIGN KEY ("reward_id") REFERENCES "reward"("id") ON DELETE CASCADE ON UPDATE CASCADE;
