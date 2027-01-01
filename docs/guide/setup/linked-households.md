---
title: "Linking with another household"
description: "Share chosen calendars and photo albums with another family's Lantern, such as the grandparents'."
sidebar:
  order: 17
---

Two households that each run Lantern can link, and then share chosen calendars and photo albums with each other: the grandparents see the children's swimming lessons, and you see their holiday photos. A link goes both ways, but each household chooses for itself what it shares.

**What you need first:**
- an admin in each household, signed in;
- each Lantern reachable from the other at its own address: both on the internet ([Reverse proxy and HTTPS](../reverse-proxy.md)), both in the same Tailscale network ([Set up a secure address](../start/https.md)), or both on one home network.

## Let the two reach each other

Skip this if both Lanterns have addresses on the internet. Lantern doesn't call addresses inside a home network or a Tailscale network unless you name them, so that a pasted link can't reach into your home. Do this in **both** households, each naming the other's address.

1. On the computer Lantern runs on, go to the `lantern` folder, and open its settings file:

   ```sh
   cd ~/lantern && nano .env
   ```

2. Find the line that starts `APP_ALLOW_PRIVATE_FETCH=`, and put the other household's address after it, without `https://`, such as:

   ```text
   APP_ALLOW_PRIVATE_FETCH=grandparents-lantern.tail1234.ts.net
   ```

   If the line already names something, add the new address after a comma.

3. Save with **Ctrl+O** and **Enter**, and close the editor with **Ctrl+X**.
4. Restart Lantern with the new setting:

   ```sh
   docker compose up -d
   ```

## Link the two households

**In your household:**

1. In the sidebar, under **Settings**, choose **Linked households**.
2. Under **Invite a household**, choose **Make an invitation**.

   You see **Your invitation**: a code, as text and as a QR code. It works once, for an hour.

3. Choose **Copy the code**, and send it to the other household's admin, by message or in person. Then choose **Done**.

**In the other household:**

4. In the sidebar, under **Settings**, choose **Linked households**.
5. Paste the code into **Invitation code**, under **Accept an invitation**.

   You see whose household it's from, and its address, before anything is sent.

6. Choose **Link with** and the household's name.

   The link shows under **Your links**, in both households, with when each was last heard from.

## Share a calendar or an album

Each link lists every calendar of your own, and every album you chose from Immich, with a switch beside it.

1. In **Settings → Linked households**, find the link under **Your links**.
2. Under **You share with** and their name, turn on the calendar or album to share.

   Within a minute, the other household sees it:
   - a calendar shows beside their own calendars, named for your household, such as "Smith's Family". They can't change its events;
   - an album shows in their **Photos**, and can be chosen for their screensaver. Photos you hid never leave.

What they share with you shows under their name, **shares with you**. Changes reach each other within a minute.

## What's sent

A shared calendar's events, and a shared album's photos with their captions and dates. The photos are the smaller previews Immich makes, without their location or camera details. Nothing else leaves: no members, chores, lists, meals, or anything you haven't shared. Every request between the two is signed with keys the two Lanterns made when they linked, so nobody else can pretend to be either of them.

Each household keeps a copy of the calendars the other shares, so they still show while the other is offline.

Photos aren't copied. Each time one is shown in the other household, their Lantern asks yours for it, and yours gets it from your Immich. So your photos show there only while your Lantern and your Immich are both running. A wall display goes on showing the ones it has already loaded. A household that hasn't updated its Lantern yet may still keep copies of your photos.

## Stop sharing, or unlink

- **Stop sharing one thing:** turn its switch off. Your Lantern stops sharing it at once, and it leaves the other household within a minute or two. If their Lantern is off, it leaves once it's running again, which can take a few hours. Deleting a shared calendar, or no longer choosing a shared album from Immich, stops sharing it too.
- **Unlink:** choose **Unlink** on the link, then confirm. What you shared leaves their Lantern, and what they shared leaves yours, photos included. If you chose one of their photos as someone's picture, or for a reward or a routine, that goes too. To link again, make a new invitation.

## Common problems

- **"That isn't an invitation code."** Copy the whole code again, from **Copy the code**.
- **The invitation doesn't work.** It's been more than an hour, or it was used already. Make a new one.
- **"Can't reach this household. Lantern keeps trying."** The other Lantern is off, or can't be reached at its address. Check it's running, and that each computer can reach the other. Its calendars still show meanwhile, and its photos don't.
- **A linked household's photos show a gray picture.** Their Lantern or their Immich is off, or can't be reached. The photos come back once both are running again.
- **Linking fails, or says it can't reach the other household, over Tailscale or a home network.** Each Lantern needs the other's address in its settings file. See [Let the two reach each other](#let-the-two-reach-each-other), and check both households did it.
- **There are no albums to share.** Albums come from Immich. Connect it and choose albums first ([Photos](../use/photos.md)).
- **Inviting, unlinking, or turning a share off says Lantern can't do it until an admin acts on the notice.** Your Lantern was restored without its old secret key. Use the notice at the top of the app first: put the old key back, or reset the links.
- **"That household's Lantern can't link until its admin acts on a notice there."** The other household was restored without its old secret key. Ask their admin to deal with the notice at the top of their app, then paste the code again.
- **A link says "Link again to share with" the other household.** Your Lantern was restored without its old secret key, as after moving from hosting, and an admin reset its keys, so the other household can't check what yours sends. Their calendars keep updating here, but their photos don't show until you link again. Choose **Unlink**, ask them to unlink you too, and then send them a new invitation.

**Next:** [Mirroring a list into another app](list-sync.md).
