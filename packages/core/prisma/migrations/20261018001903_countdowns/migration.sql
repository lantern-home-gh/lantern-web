-- Migration: Countdowns to a date, an event, or a birthday (CAL-10): countdown and countdown_member, with one target.

-- CreateTable
CREATE TABLE "countdown" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "emoji" TEXT,
    "target_date" DATE,
    "event_id" UUID,
    "birthday_member_id" UUID,
    "show_on_display" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "countdown_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "countdown_member" (
    "countdown_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,

    CONSTRAINT "countdown_member_pkey" PRIMARY KEY ("countdown_id","member_id")
);

-- CreateIndex
CREATE INDEX "countdown_event_id_idx" ON "countdown"("event_id");

-- CreateIndex
CREATE INDEX "countdown_birthday_member_id_idx" ON "countdown"("birthday_member_id");

-- CreateIndex
CREATE INDEX "countdown_member_member_id_idx" ON "countdown_member"("member_id");

-- AddForeignKey
ALTER TABLE "countdown" ADD CONSTRAINT "countdown_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "countdown" ADD CONSTRAINT "countdown_birthday_member_id_fkey" FOREIGN KEY ("birthday_member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "countdown_member" ADD CONSTRAINT "countdown_member_countdown_id_fkey" FOREIGN KEY ("countdown_id") REFERENCES "countdown"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "countdown_member" ADD CONSTRAINT "countdown_member_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: exactly one target (Prisma doesn't model CHECK constraints, and leaves this one alone in later diffs).
ALTER TABLE "countdown" ADD CONSTRAINT "countdown_target_check" CHECK (
  num_nonnulls("target_date", "event_id", "birthday_member_id") = 1
);
