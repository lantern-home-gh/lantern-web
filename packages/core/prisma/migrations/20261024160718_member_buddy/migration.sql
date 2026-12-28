-- Migration: A member's buddy avatar from the built-in set (THM-3).

-- AlterTable
ALTER TABLE "member" ADD COLUMN     "buddy_id" VARCHAR(20);
