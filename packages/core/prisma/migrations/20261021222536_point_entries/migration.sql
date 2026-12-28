-- Migration: The points ledger, append-only

-- CreateEnum
CREATE TYPE "point_reason" AS ENUM ('chore', 'routine', 'habit', 'bonus', 'penalty', 'redemption', 'reversal', 'adjustment');

-- CreateTable
CREATE TABLE "point_entry" (
    "id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "delta" INTEGER NOT NULL,
    "reason" "point_reason" NOT NULL,
    "ref_type" VARCHAR(32),
    "ref_id" VARCHAR(64),
    "note" VARCHAR(200),
    "created_by" VARCHAR(80) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "point_entry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "point_entry_member_id_created_at_idx" ON "point_entry"("member_id", "created_at");

-- AddForeignKey
ALTER TABLE "point_entry" ADD CONSTRAINT "point_entry_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "member"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: the ledger is append-only (RWD-2), so the database refuses an update or a delete of an entry. A reset
-- to the demo truncates the table, which row triggers don't see.
CREATE FUNCTION "point_entry_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'point_entry is append-only';
END;
$$;

CREATE TRIGGER "point_entry_append_only" BEFORE UPDATE OR DELETE ON "point_entry"
  FOR EACH ROW EXECUTE FUNCTION "point_entry_append_only"();
