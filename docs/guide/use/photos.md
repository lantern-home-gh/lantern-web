---
title: "Photos"
description: "Show the family's photos from Immich on Home, in Photos, and on the wall display, and let relatives send photos with a private link."
sidebar:
  order: 11
---

Lantern shows the family's photos on Home, in **Photos**, and on the wall display when nobody's using it. The photos come from Immich, a photo library you run yourself, like Lantern. Relatives without a login can also send photos through a private link. Nothing they send shows until an adult approves it, unless you turn on automatic approval for their link.

**What you need first:**
- to show photos: an Immich server, and you signed in to Lantern as an admin ([Immich's website](https://immich.app) explains how to set one up);
- to let relatives send photos: you signed in as an adult or admin. Immich is optional for this.

## Connect Immich

1. In Immich, open **Account Settings → API Keys**, and make a key for Lantern. Give it the permissions `album.read`, `asset.read`, and `asset.view`, or all of them. Copy the key.
2. In Lantern's sidebar, under **Settings**, choose **Integrations**.
3. Under **Immich**, type your Immich server's address into **Server address**, such as `http://immich.local:2283`.
4. Paste the key into **API key**.
5. Choose **Test and save**.

   Lantern checks the address, and that the key may show photos. Then it says "Connected to" your server, with Immich's version.

6. Under **Albums to show**, turn on each album the family should see.

   Within a few minutes, the albums' photos show in **Photos**.

Lantern checks Immich for changes every 15 minutes. Choose **Sync now** to check straight away. A new photo shows after the next check, or a few minutes later if Immich is still making its preview. A photo removed from Immich, or from a chosen album, leaves Lantern too. Lantern never changes or deletes anything in Immich.

The photos stay in Immich. Lantern gets each one from there when a screen shows it, so Immich has to be running. While it's down, a screen shows the photos its device has kept, and an empty square for the rest. A wall display keeps the most, so its screensaver carries on.

To bring in short videos too, turn on **Short videos**. Videos of 30 seconds or less play muted in Photos and on the wall display. Longer ones are left out. A new video can take 10 minutes or more to show, which gives Immich time to convert it.

**For sharper photos on a 4K screen,** make Immich's previews larger. In Immich, open **Administration → Settings → Image Settings → Preview Settings**, and set **Resolution** to **4K**. New photos then come larger. For the ones already there, run **Generate Thumbnails** for all photos in Immich's job list. A device that has kept a smaller one can go on showing it for some time.

## Look at the photos

![The Photos screen: a chip for each album above a grid of photos](./images/photos.webp)

1. In the sidebar, choose **Photos**.

   You see the photos, newest first, with a chip for each album at the top. **Recently added** shows the last 30 days' new photos. Photos added since you last looked say **new**.

2. Choose an album's chip to see only that album, or **All photos** for everything.
3. Choose a photo to see it large. Move between photos with **Previous photo** and **Next photo**. Choose **Close** when you're done.

A video shows a play badge and its length, and plays when you open it.

**Hide a photo for good:** adults can open a photo, choose **Hide**, then **Hide** again. It leaves every screen, and it can't come back in Lantern. If Lantern has a copy of it, the copy is deleted, after 30 days if it's [in a storage bucket](../backups.md#keep-uploaded-photos-in-a-storage-bucket). Nothing changes in Immich.

Home's **Photos** card plays recent photos as a slideshow ([Home](home.md)). The wall display's screensaver shows the albums its settings choose ([Using a wall display](displays.md#the-screensaver)).

## Let a relative send photos

A relative gets a private link they open in any browser, with no login and no app.

1. In **Photos**, choose **Upload links**.

   You see **Upload links**.

2. Type who it's for into **Who it's for**, such as "Grandma".
3. Under **Lasts**, choose how long the link works: **Until revoked**, or 7, 30, or 90 days.
4. To have their photos show without anyone checking them first, turn on **Approve photos automatically**. Leave it off to approve each photo yourself.
5. Choose **Make link**.

   You see **Link for** and their name, with the link and its QR code.

6. Choose **Copy link** and send it to them, or let them scan the QR code. Lantern shows each link only once.
7. Choose **Done**.

   The link shows in the list, with how many of their photos are waiting.

When they open the link, they see **Send photos to** your household's name and nothing else. They choose up to 10 photos at a time, add a note if they like, such as who's in them, and choose **Send**. **Send more** lets them send the next ones. Each photo can be up to 25 MB, and a link takes up to 50 an hour. Videos can't be sent.

To stop a link working, choose **Revoke** beside it, then **Revoke** again. Photos waiting for approval stay until you decide.

### Approve a link's photos automatically

You can turn this on or off for any link, including one you sent long ago. The link itself doesn't change, so there's nothing to send again.

1. In **Photos**, choose **Upload links**.
2. Beside the link, turn on **Approve automatically**.

   Photos sent through it from now on are added without waiting for you, with the sender's note as the caption.

Photos that were already waiting stay under **Sent by family** until you decide.

Anyone who has the link can send photos, and with this on they can show on the wall display before anyone has looked at them. Turn it on only for someone you trust with the link. If a photo shouldn't be there, [hide it for good](#look-at-the-photos), and turn off **Approve automatically** or revoke the link.

## Approve what they send

Sent photos wait under **Sent by family**, above the photos in **Photos**, for adults and admins. Photos from a link with **Approve automatically** on skip this, unless Lantern couldn't add one. That one waits here with the reason.

1. Look at each photo, with who sent it and their note.
2. Choose **Approve** to add it, with their note as its caption.

   Or choose **Decline** to delete it.

Approved photos go:
- **with Immich connected,** into Immich, in the album chosen under **Where family uploads go** in **Settings → Integrations**, then into Lantern at the next sync. For this, the Immich key needs three more permissions: `asset.upload`, `albumAsset.create`, and `asset.update`;
- **without Immich,** into Lantern's own **From family** album.

## Common problems

- **Test and save fails.** Check the address opens Immich in a browser on the same network, and that the key has the permissions in step 1. Lantern says what Immich answered.
- **Photos says "No photos yet."** No albums are chosen yet, or the first sync is still running. Turn on albums under **Albums to show**, and choose **Sync now**.
- **A photo is missing.** It isn't in a chosen album, or it was hidden. A photo Immich can't make a preview of is left out too.
- **Photos show as empty squares.** Immich is down, or Lantern can't reach it. Check that Immich opens at the address in **Settings → Integrations**. The photos show again once it does.
- **Immich says the key lacks a permission.** The key may list photos but not show them. Make a new key with the permissions in step 1, and paste it under **Immich** in **Settings → Integrations**. Until then, the photos in Lantern stay as they were at the last sync that worked.
- **"This link doesn't work any more."** The relative's link expired or was revoked. Make them a new one.
- **An approved photo doesn't appear.** With Immich, it shows after the next sync. Choose **Sync now**. If it went back to **Sent by family** with a reason, choose an album under **Where family uploads go**, or check the key's three extra permissions.
- **"This photo is in Immich's trash."** Someone deleted the same photo in Immich, and Immich won't add it a second time. Restore it from the trash in Immich, then choose **Approve** again. If it was deleted on purpose, choose **Decline**.
- **"… is larger than 25 MB."** The relative can send a smaller copy, such as a screenshot of it.
- **A relative sees "The household has no room for more photos right now."** Uploaded photos have used up their limit. Once you've made room, they can send theirs again ([Room for uploaded photos](../backups.md#room-for-uploaded-photos)).

**Next:** [Using a wall display](displays.md).
