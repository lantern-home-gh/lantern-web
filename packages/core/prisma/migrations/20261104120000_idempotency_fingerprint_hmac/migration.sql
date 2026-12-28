-- Migration: forgets every stored idempotency key, whose fingerprints were bare SHA-256s of their bodies

-- A body can be a PIN or a password, and a bare hash let anyone holding the database or a backup crack it quickly;
-- fingerprints are now an HMAC under APP_SECRET_KEY, so the old ones would never match a retry anyway. Stored answers
-- went too, as some held show-once secrets. A write retried across the upgrade runs again, which Lantern's writes allow
-- for (creates with the browser's id, checks as states).
DELETE FROM "idempotency_key";
