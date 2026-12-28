-- Migration: moves displays whose home tab is the calendar to Home, once (DASH-1, DSP-2); the others stay

-- Before Home, the calendar was the default, and Settings → Displays saved it with every save, so a stored "calendar"
-- can't be told from a choice. After this, it is one.
UPDATE "device"
SET "settings" = jsonb_set("settings", '{homeTab}', '"home"')
WHERE "settings"->>'homeTab' = 'calendar';
