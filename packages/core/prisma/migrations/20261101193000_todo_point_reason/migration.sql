-- Migration: adds the to-do point reason, a star for whoever checks off a to-do (RWD-1)

-- AlterEnum
ALTER TYPE "point_reason" ADD VALUE 'todo';
