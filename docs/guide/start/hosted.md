---
title: "Lantern Home, hosted"
description: "The three ways to have Lantern Home, what the free hosted plan leaves out, and how to move between them."
sidebar:
  order: 9
---

This page helps you choose how to have Lantern Home: on a computer of your own, or hosted for you. You don't need anything yet to read it.

## Three ways

- **Self-hosted, free forever.** You run Lantern on a computer in your home, with everything in it. Your family's things never leave that computer. [Install Lantern Home](install.md) shows how.
- **Hosted, free.** Lantern Home runs it for you at an address of your own, such as `garcia.lanternhome.app`. There's nothing to install, and it has almost everything, but not the parts listed below.
- **Hosted, Lantern Full.** The same, with everything: $1 for the first month, then $5 a month, in US dollars.

A hosted Lantern connects only to services on the internet. It can't reach anything on your home network, such as an Immich server, an AI model, or Home Assistant, so use those with Lantern on your own computer.

On either hosted plan, your household has 1 GB for the photos people upload: their own pictures, recipe photos, and photos relatives send. Photos from Immich don't count. An admin sees how much is used in **Settings → Storage** ([Room for uploaded photos](../backups.md#room-for-uploaded-photos)).

Hosted or not, it's the same Lantern, and it's open source. Each hosted household has its own copy, with its own database, so your family's things are never stored beside another family's. Hosted households live on Lantern Home's own servers, and Lantern Home doesn't track you, there or anywhere. The one thing Lantern sends it is [usage and error reports](../usage-reports.md), with none of your family's things in them. On Lantern Full an admin can turn them off, and on the free plan they're always on.

## What the free plan leaves out

- **AI:** importing from emails, PDFs, and photos, reading receipts, and meal ideas.
- **Photos:** the photo library, Immich albums, family upload links, and the screensaver's photos. A recipe keeps its own photo.
- **The budget.**
- **More than one wall display.** One display works. Pairing a second needs Lantern Full.

Where one of these would be, Lantern says **comes with Lantern Full**. An admin sees **Upgrade to Lantern Full** there, which opens your account's page to upgrade.

Changing plan never deletes anything. If you move from Lantern Full to free, your budget, photos, and extra displays are kept but hidden, and they come back when you upgrade again.

## Moving to self-hosting

You can take your household home at any time. In **Settings → Backups**, an admin downloads the latest backup. Install Lantern Home on your own computer, then [restore the backup](../restore.md) into it.

The backup brings your household's records and settings: its members with their passwords and PINs, the calendars and events, chores, stars and rewards, lists, meals, recipes, and the budget. Everyone signs in at the new address with the password they already have.

Two things stay behind:

- **Photo files.** The backup holds no photos, so recipe photos, members' and routine steps' pictures, photos sent through upload links, and receipts show as blank squares. Photos from Immich come back once you connect Immich again. To keep a copy of the others, an admin can choose **Export everything** before you move ([Backups and storage](../backups.md#export-everything)), though Lantern can't restore from it.
- **Saved connections.** Lantern locks their keys and passwords with a secret that only your hosted Lantern has, so your own Lantern can't read them.

After the move, set these up again:

- In **Settings → Calendars**, unsubscribe from each calendar that comes from Google, Apple, Proton, or another app, and subscribe to it again.
- In **Settings → Integrations**, enter Immich's API key again, and remove each list sync and add it again.
- In **Settings → Inbox**, enter the mailbox's app password again.
- In **Settings → AI**, enter the API key again.
- Pair each wall display again at the new address.
- Under **Calendar feeds**, make a new feed for each calendar app that shows Lantern's events, since the old links lead to the hosted address.
- At the top of the app, choose the notice that notifications and links are paused, then reset them. Their key stayed with your hosted Lantern too.
- On each device, turn notifications on again, and choose what each one gets ([Use Lantern on your phone or tablet](phone.md#turn-on-notifications)).
- In **Settings → Linked households**, each household you were linked with says to link again. Unlink it, ask them to unlink you too, and then send them a new invitation ([Linking with another household](../setup/linked-households.md)).

## Common problems

- **Something you used has gone, with a "comes with Lantern Full" note.** Your household is on the free plan, perhaps after a payment failed. Nothing was deleted. An admin can upgrade to bring it back.
- **A second wall display won't pair.** The free plan has one display. Upgrade, or revoke the first under **Displays**.
- **Lantern Full can't connect to Immich, an AI model, or a list app.** The service is on your home network, where a hosted Lantern can't reach. Give it an address on the internet, or move to your own computer.
- **After moving, a saved connection fails.** Its key stayed with your hosted Lantern. Enter it again, as in [Moving to self-hosting](#moving-to-self-hosting).
- **"There's no room for more uploaded photos."** Your household has used its 1 GB. Everything else keeps working. An admin can make room ([Room for uploaded photos](../backups.md#room-for-uploaded-photos)).

## Next

[Before you start](before-you-start.md) if you'd rather run Lantern yourself, or [Make your first plans](first-plans.md) once your hosted household is set up.
