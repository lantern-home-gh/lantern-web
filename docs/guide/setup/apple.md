---
title: "Showing an Apple calendar on Lantern"
description: "Show an iCloud calendar on Lantern's calendar and wall display, kept up to date by itself."
sidebar:
  order: 11
---

This page puts an Apple Calendar (iCloud) calendar on Lantern. Its events show on Lantern's calendar, on Home, and on the wall display, in the colours of the people you choose. You keep adding and changing them in Apple Calendar, and Lantern follows.

**What you need first:**
- an iPhone, iPad, or Mac signed in to the iCloud account that owns the calendar;
- you signed in to Lantern as an admin.

## Make the calendar public and copy its link

Lantern reads the calendar through its public link. "Public" means anyone with the link can see it. Nobody can find it without the link.

**On an iPhone or iPad:**

1. Open **Calendar**, and tap **Calendars** at the bottom.
2. Tap the info button beside the iCloud calendar you want on Lantern.
3. Turn on **Public Calendar**.
4. Tap **Share Link**, then **Copy**.

   The link is copied. It starts with `webcal://`.

**On a Mac:**

1. Open **Calendar**. If you don't see your calendars, choose **View → Show Calendar List**.
2. Point at the iCloud calendar, and click its **Share Calendar** button.
3. Select **Public Calendar**, then click **Done**.
4. Click **Share Calendar** again, and copy the link it shows.

Keep the link like a password. Lantern stores it encrypted and never shows it again.

## Subscribe in Lantern

5. In Lantern, in the sidebar, under **Settings**, choose **Calendars**.
6. Choose **Subscribe to a calendar**.

   You see **Subscribe to a calendar**.

7. Paste the link into **Calendar link**.

   Under **Where is the calendar?**, **Apple iCloud** is chosen for you.

8. Type a **Name**, such as "Family", and choose a **Colour**.
9. Under **Usual members**, choose the people its events belong to, so they show in their colours.
10. Choose **Subscribe**.

    Lantern checks the link, then takes you back to **Calendars**, where the new calendar shows under **Apple iCloud**. Its events are on the calendar straight away.

## Keep it up to date

Lantern checks the calendar for changes every 15 minutes.

- **To check now:** in **Settings → Calendars**, choose the calendar, then **Sync now**.
- **To check more or less often:** choose the calendar, and change **Check for changes**.

Lantern shows each event's title, time, place, and notes, and repeating events with their changes. Alerts and attachments stay in Apple Calendar. The events can't be changed in Lantern. Change them in Apple Calendar. In Lantern, you can still choose who an event is for, or hide it ([The calendar](../use/calendar.md#events-from-subscribed-calendars)).

## Stop showing it

1. In **Settings → Calendars**, choose the calendar.
2. Choose **Unsubscribe**, then **Unsubscribe** again.

   Its events leave Lantern. Nothing changes in Apple Calendar. To stop the link working everywhere, turn off **Public Calendar** in Apple Calendar too.

## Common problems

Lantern shows what went wrong under the calendar's name in **Settings → Calendars**:

- **"Nothing is at that link. In Apple Calendar, check that Public Calendar is still on…"** The calendar stopped being public, or its link changed. Turning **Public Calendar** off and on makes a new link. Copy the link again, unsubscribe, and subscribe again with it.
- **"Apple refused that link."** Turn on **Public Calendar** for the calendar, and copy its public link.
- **"That link doesn't lead to a calendar."** You copied a web page's address. Copy the calendar's own link from **Share Link**.
- **"Lantern can't reach that calendar's server."** The computer Lantern runs on can't reach the internet. Check its connection.
- **There's no Public Calendar.** The calendar is "On My iPhone" or "On My Mac", not in iCloud. Only iCloud calendars can be shared this way.

**Next:** [Showing a Proton calendar on Lantern](proton.md), or [Seeing Lantern's calendar in another calendar app](subscribe.md).
