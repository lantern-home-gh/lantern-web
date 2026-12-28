---
title: "Upgrading Lantern"
description: "See what's new in Lantern Home, and move to the newest version safely."
sidebar:
  order: 1
---

Lantern never updates itself. You choose when to move to a new version. This page shows where to read about new versions, and how to upgrade in a few commands. Lantern backs itself up before every upgrade.

**What you need first:**
- Lantern installed as in [Install Lantern Home](start/install.md), in a folder called `lantern`;
- a terminal on the server, the same window you installed from.

## Find out what's new

Every version's changes are listed in [the changelog on GitHub](https://github.com/lantern-home-gh/lantern-web/blob/main/CHANGELOG.md), newest first. Your Lantern doesn't tell you about new versions yet, so look there now and then.

## Upgrade

1. Read [the changelog](https://github.com/lantern-home-gh/lantern-web/blob/main/CHANGELOG.md) from your version up to the newest. It says if anything needs doing besides the steps below.
2. On the server, go to the `lantern` folder:

   ```sh
   cd ~/lantern
   ```

3. Write down exactly which version you have now, in case you want to go back:

   ```sh
   docker image inspect --format '{{index .RepoDigests 0}}' ghcr.io/lantern-home-gh/lantern-web:latest | tee previous-version.txt
   ```

   You see one line with `@sha256:` in it. It's also saved in a file called `previous-version.txt`.

4. Download the newest `docker-compose.yml`:

   ```sh
   curl -fLO https://raw.githubusercontent.com/lantern-home-gh/lantern-web/main/docker-compose.yml
   ```

   It replaces the old one. Most versions don't change it, but downloading it keeps you in step.

5. If the changelog lists new settings, open the settings file with `nano .env` and add them. Save with **Ctrl+O** and **Enter**, and close the editor with **Ctrl+X**.
6. Download the new version and restart:

   ```sh
   docker compose pull && docker compose up -d
   ```

   You see the new version download, then Lantern's parts start. First, Lantern backs up the database, then brings it up to date for the new version. Lantern starts only once that has worked.

7. Check the new version is running:

   ```sh
   curl -s http://localhost:3000/healthz
   ```

   You see `"status":"ok"`, and the version now running after `"version":`.

Open Lantern in your browser. Wall displays reload by themselves at their next quiet moment, and open apps offer to reload.

## Go back to the version before

If the new version has a problem, you can go back.

- **If the changelog said nothing about changes to the database,** open `.env`, replace what follows `APP_IMAGE=` with the line in `previous-version.txt`, save, and run `docker compose up -d`.
- **Otherwise,** the old version can't read the updated database. First restore the backup Lantern made just before the upgrade, listed as **Before an update** in **Settings → Backups** ([Restoring a backup](restore.md)). Then set the old version the same way.

When you're ready to upgrade again, set `APP_IMAGE` back to `ghcr.io/lantern-home-gh/lantern-web:latest`.

## Common problems

- **`curl` says `The requested URL returned error: 404`.** The address isn't right. Copy the whole command again and run it.
- **`docker compose pull` says `manifest unknown` or `not found`.** `APP_IMAGE` in `.env` is wrong. It should be `ghcr.io/lantern-home-gh/lantern-web:latest`.
- **Lantern doesn't start after upgrading.** See what happened while bringing the database up to date: `docker compose logs migrate`. Your data is safe in the backup it made first. It won't try again by itself. Once you've fixed what the message says, such as freeing disk space, try again with `docker compose up -d --force-recreate migrate`, then `docker compose up -d`. Otherwise go back to the version before (above), and report the message with **More → Report a bug**.

**Next:** [Backups and storage](backups.md).
