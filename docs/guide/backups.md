---
title: "Backups and storage"
description: "How Lantern backs itself up, how to keep a copy somewhere safe, exporting everything, and keeping an eye on the disk and the room for photos."
sidebar:
  order: 2
---

Lantern backs up its database every night by itself. This page shows where those backups are, how to keep a copy off the server so a broken disk can't take everything, how to export the household's data, and how to keep an eye on the disk.

**What you need first:** Lantern installed as in [Install Lantern Home](start/install.md), and you signed in as an admin.

## What Lantern does by itself

- **Every night at 3:00,** in the household's time zone, Lantern copies its whole database into the `data/backups` folder, inside the `lantern` folder on the server.
- **Before every upgrade,** it makes another, listed as **Before an update**.
- It keeps the three newest backups, counting both kinds, and deletes older ones as new ones are made.

To see them, choose **Backups** under **Settings** in the sidebar. To make one now, choose **Back up now**. The new copy appears within a minute or so.

The backups hold the household's calendars, events, chores, lists, recipes, members, and settings. Photos aren't in them. They're in the `data/photos` folder beside them.

## Keep a copy somewhere else

A backup on the same disk as Lantern doesn't survive that disk breaking. Copy these to another computer, a USB drive, or a backup service, regularly, such as every night after 3:30:

- **the `data` folder,** with the backups and the photos;
- **the `.env` file,** which holds Lantern's secret key. Without it, a restored Lantern can't read its saved connections, such as Immich's key or the inbox's password.

Leave out the `postgres` folder. It's the live database, and a copy taken while Lantern runs may not open. The backups in `data/backups` are its safe copies.

For example, to copy both to a USB drive that shows up as `/media/usb`:

```sh
cd ~/lantern && sudo cp -a data .env /media/usb/
```

Keep the copy as safe as the server: `.env` and the backups hold the household's details.

You can also download any backup from Lantern itself. In **Settings → Backups**, an admin presses **Download** beside it. This is how a household that Lantern Home hosts keeps a copy, or moves to its own server ([restoring a backup](restore.md)).

## Export everything

Export gives you the household's data in a form you can read without Lantern, to keep or to move somewhere else.

1. In the sidebar, under **Settings**, choose **All settings**.
2. Under **Export everything**, choose **Download (.zip)**.

   Your browser downloads a zip file: the household's records as `data.json`, and every photo. Passwords, PINs, and keys are left out.

An export isn't for restoring Lantern. Use the backups for that ([Restoring a backup](restore.md)).

## Keep an eye on the disk

1. In the sidebar, under **Settings**, choose **Storage**.

   You see how full the server's disk is, and how much space the photos and backups take.

2. Under **Warning**, choose how full the disk may get before admins are warned, under **Warn when storage is**, such as **90% full**.

Past that, admins see **Disk** and how full it is at the top of the app. Once the disk is full, Lantern can't save backups or photos. To free space, make room on the server. Photos from Immich take none there, apart from copies an earlier version made. Choosing fewer Immich albums ([Photos](use/photos.md)) deletes the copies of their photos.

If your household is hosted by Lantern Home, you see how much room uploaded photos take instead ([below](#room-for-uploaded-photos)).

## Room for uploaded photos

A household hosted by Lantern Home has 1 GB for the photos people upload. On your own server there's no limit unless you set one: put the number of megabytes after `APP_STORAGE_LIMIT_MB=` in `.env`, such as `5000` for 5 GB, and start Lantern again with `docker compose up -d`.

These count:

- pictures people upload of themselves or of someone in the household;
- recipe photos you upload in a recipe's editor;
- photos relatives send through an upload link, the ones waiting for approval included.

Photos from Immich don't count. Neither do pictures chosen from **Photos**, photos that come with an imported recipe, link previews, receipts, and backups.

**Settings → Storage** shows how much is used and what takes it. Past the amount you chose under **Warning**, admins see **Photo storage** and how full it is at the top of the app. A photo that doesn't fit is refused, and everything else keeps working.

To make room:

- **Decline a photo** waiting under **Sent by family** in **Photos**. Its room is free right away. With Immich connected, approving it makes room too, since the photo moves to Immich.
- **Hide a photo** in the **From family** album ([Photos](use/photos.md#look-at-the-photos)). Lantern deletes it for good, and its room is free right away.
- **Remove a picture or a recipe's photo.** Lantern deletes it overnight, so its room is free within 2 days. One you've replaced goes the same way. If you delete a whole recipe, its photo goes 30 days later, so remove the photo first if you need the room.

On the free plan you can only do the last of these, since the other two need the photo library. If you moved from Lantern Full to free, photos your family sent still count, and you need Lantern Full to hide or decline them.

## Common problems

- **Backups says "No backups yet."** The first one is made tonight at 3:00. Choose **Back up now** to make one straight away.
- **"Lantern couldn't start a backup."** Try again in a moment. If it keeps failing, check the disk isn't full in **Settings → Storage**.
- **The copy to a USB drive says "Permission denied".** Some files in `data` belong to Lantern, not you. Put `sudo` in front of the copy command, as in the example.
- **The disk keeps filling up.** Photos usually take the most. **Settings → Storage** shows how much comes from Immich, family uploads, and linked households.
- **"There's no room for more uploaded photos."** Uploaded photos have used up their limit. An admin can make room ([Room for uploaded photos](#room-for-uploaded-photos)).

**Next:** [Restoring a backup](restore.md).
