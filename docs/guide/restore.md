---
title: "Restoring a backup"
description: "Put Lantern back the way it was at one of its backups, after a mistake, a failed upgrade, or on a new computer."
sidebar:
  order: 3
---

This page puts Lantern back the way it was when a backup was made: after something was deleted by mistake, after an upgrade went wrong, or on a new computer after the old one broke. Everything that happened after the backup is lost, so pick the backup carefully.

**What you need first:**
- a terminal on the server, in the `lantern` folder (`cd ~/lantern`);
- the backup to restore, in `data/backups` ([Backups and storage](backups.md)). On a new computer, install Lantern first ([Install Lantern Home](start/install.md)), then put back your copy of the `data` folder and the old `.env` file, before these steps.

The commands below use the names Lantern's settings file starts with: a database and user both called `lantern`. If you changed `POSTGRES_DB` or `POSTGRES_USER` in `.env`, use yours.

## Choose the backup

1. List the backups:

   ```sh
   ls -l data/backups/
   ```

   You see files such as `lantern-2026-11-01T03-00-00Z.dump`, made at that time, and `pre-migrate-20261101T120000Z.dump`, made just before an upgrade. The times are in UTC.

2. Pick the one from just before things went wrong. To undo an upgrade, pick the `pre-migrate` one from just before it.

## Stop Lantern, but keep the database running

3. Stop the app and the worker:

   ```sh
   docker compose stop web worker
   ```

   Lantern stops showing anywhere. The database keeps running, so it can be restored.

## Put the backup in place

4. Copy the backup into the database's container, with your backup's name:

   ```sh
   docker compose cp data/backups/lantern-2026-11-01T03-00-00Z.dump postgres:/tmp/restore.dump
   ```

5. Empty the database:

   ```sh
   docker compose exec postgres dropdb --username=lantern --force lantern
   docker compose exec postgres createdb --username=lantern --owner=lantern lantern
   ```

6. Restore the backup into it:

   ```sh
   docker compose exec postgres pg_restore --username=lantern --dbname=lantern --no-owner --no-privileges --exit-on-error /tmp/restore.dump
   ```

   When it finishes without a message, the restore worked. If it stops with an error, read it, fix what it says, and run steps 5 and 6 again.

7. Remove the copy:

   ```sh
   docker compose exec postgres rm /tmp/restore.dump
   ```

## Put the photos back

Skip this if you're restoring on the same computer and the photos are fine.

8. Put back the `photos` folder from the same copy as the backup, such as on a USB drive at `/media/usb`:

   ```sh
   sudo rm -rf data/photos && sudo cp -a /media/usb/data/photos data/photos
   ```

A photo whose file is missing shows as a blank square, and nothing else breaks. Photos from Immich aren't affected, because Lantern shows them from Immich.

**If you keep uploaded photos in a storage bucket,** they aren't in the `photos` folder, and they don't need to be. With the old `.env` file, Lantern finds them in the bucket again, on a new computer too. Three things to know:

- A photo deleted after the backup was made comes back as a blank square. Within 30 days you can still get it back: in the bucket, move its folder from `deleted/photos` to `photos`.
- A photo uploaded after the backup was made is still in the bucket, but the restored Lantern doesn't know about it. Download it from there and upload it again. Once a photo has been there for 30 days, Lantern may move it to `deleted/` at night, where you can find it for another 30.
- If the old computer still works, stop Lantern there before you start it on the new one. Two Lanterns with one bucket can clear out each other's photos.

## Start Lantern

9. Start it:

   ```sh
   docker compose up -d
   ```

   Lantern backs up the restored database, brings it up to date if the backup is from an older version, and starts.

10. Open Lantern in your browser, and sign in.

    You see the household as it was at the backup. Anyone signed in since then is signed out.

## Common problems

- **`dropdb` says the database is being accessed by other users.** Lantern's app or worker is still running. Run step 3 again, then step 5.
- **`pg_restore` stops with an error.** The backup may be damaged, or only half written. Try the backup before it.
- **Saved connections don't work after restoring on a new computer,** such as Immich or the inbox. The `.env` file isn't the old one, so Lantern can't read their saved keys. Put back the old `.env` and run step 9 again, and everything works as before, notifications and links with other households too. Without the old `.env`, enter the keys again in **Settings**. Admins also see a notice at the top of the app that notifications and links are paused. Choose it, then reset them. Afterwards each person opens **More → Notifications** on each device, and turns notifications on if they're off, and each household you were linked with is linked again ([Linking with another household](setup/linked-households.md)).
- **`No such file or directory` for the backup.** Check its name with step 1, and type it exactly, or copy it from the list.

**Next:** [Getting back in](locked-out.md).
