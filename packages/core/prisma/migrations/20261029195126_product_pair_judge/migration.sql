-- Migration: Records who judged each duplicate pair: Lantern's rules or the AI

-- CreateEnum
CREATE TYPE "product_pair_judge" AS ENUM ('rules', 'ai');

-- AlterTable
ALTER TABLE "product_pair" ADD COLUMN     "judge" "product_pair_judge" NOT NULL DEFAULT 'ai';
