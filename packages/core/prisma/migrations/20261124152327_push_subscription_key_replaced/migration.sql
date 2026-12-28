-- Migration: push_subscription.key_replaced_at: when an admin's reset replaced the key pair a subscription was made with, so its prefs wait for the browser's new subscription (#1942)

-- AlterTable
ALTER TABLE "push_subscription" ADD COLUMN     "key_replaced_at" TIMESTAMPTZ(3);
