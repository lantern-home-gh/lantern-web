-- Migration: Adds the linked photo source, a linked household's shared photo kept here

-- AlterEnum
ALTER TYPE "photo_source" ADD VALUE 'linked';
