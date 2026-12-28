-- Migration: DASH-2 (#1798): a member's own Home layout keeps its scale; the cards' places ride in `cards`.

-- AlterTable
-- Null for every row from before the grid, which reads as 100%.
ALTER TABLE "member_dashboard" ADD COLUMN "scale" SMALLINT;

-- Hand-added: the scale is 75% to 150% in steps of 5, as @app/shared's dashboardScaleSchema writes it.
ALTER TABLE "member_dashboard" ADD CONSTRAINT "member_dashboard_scale_check" CHECK ("scale" BETWEEN 75 AND 150 AND "scale" % 5 = 0);
