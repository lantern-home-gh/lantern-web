---
title: "Showing a Google calendar on Lantern"
description: "Show a Google calendar on Lantern's calendar and wall display, kept up to date by itself."
sidebar:
  order: 10
---

This page puts a Google calendar on Lantern, such as a work calendar or a shared family calendar you already keep in Google. Its events show on Lantern's calendar, on Home, and on the wall display, in the colours of the people you choose. You keep adding and changing them in Google Calendar, and Lantern follows.

**What you need first:**
- a computer with a web browser, since the Google Calendar mobile apps don't have the setting you need;
- the Google account that owns the calendar;
- you signed in to Lantern as an admin.

## Copy the calendar's secret address

1. On the computer, open [Google Calendar](https://calendar.google.com).
2. Choose **Settings**, the gear at the top right, then **Settings**.
3. On the left, under **Settings for my calendars**, choose the calendar you want on Lantern.

   Its settings open.

4. Choose **Integrate calendar**.

   You see the calendar's addresses.

5. Under **Secret address in iCal format**, choose the copy button.

   The address is copied. It starts with `https://calendar.google.com/calendar/ical/` and ends in `basic.ics`.

Anyone with the secret address can see the calendar's events, so keep it like a password. Lantern stores it encrypted and never shows it again.

## Subscribe in Lantern

6. In Lantern, in the sidebar, under **Settings**, choose **Calendars**.
7. Choose **Subscribe to a calendar**.

   You see **Subscribe to a calendar**.

8. Paste the address into **Calendar link**.

   Under **Where is the calendar?**, **Google Calendar** is chosen for you.

9. Type a **Name**, such as "Work", and choose a **Colour**.
10. Under **Usual members**, choose the people its events belong to, so they show in their colours.
11. Choose **Subscribe**.

    Lantern checks the address, then takes you back to **Calendars**, where the new calendar shows under **Google Calendar**. Its events are on the calendar straight away.

## Keep it up to date

Lantern checks the calendar for changes every 15 minutes. A change you make in Google Calendar can take a few minutes more to reach Lantern.

- **To check now:** in **Settings → Calendars**, choose the calendar, then **Sync now**.
- **To check more or less often:** choose the calendar, and change **Check for changes**, from **Every 5 minutes** to **Once a day**.

Lantern shows each event's title, time, place, and notes, and repeating events with their changes. Guests, video-call buttons, reminders, and attachments stay in Google. The events can't be changed in Lantern. Change them in Google Calendar. In Lantern, you can still choose who an event is for, or hide it ([The calendar](../use/calendar.md#events-from-subscribed-calendars)).

## Stop showing it

1. In **Settings → Calendars**, choose the calendar.
2. Choose **Unsubscribe**, then **Unsubscribe** again.

   Its events leave Lantern. Nothing changes in Google Calendar.

If someone else may have seen the secret address, choose **Reset** beside it in Google Calendar too, which makes the old address stop working.

## Common problems

Lantern shows what went wrong under the calendar's name in **Settings → Calendars**:

- **There's no Secret address in iCal format.** Your Google account belongs to a school or workplace that has turned off sharing calendars outside it. Ask its administrator, or use a personal Google calendar.
- **"Google refused that link. Copy the calendar's Secret address in iCal format, not its public address."** You copied the public address, which works only for public calendars. Copy the secret one.
- **"That Google link leads to a web page."** You copied the calendar's web link. Copy the **Secret address in iCal format**.
- **"Nothing is at that link. The secret address was reset, or the calendar was deleted."** Someone chose **Reset** beside the secret address, which makes a new one. Copy the new address, unsubscribe, and subscribe again with it.
- **"Lantern can't reach that calendar's server."** The computer Lantern runs on can't reach the internet. Check its connection.

**Next:** [Showing an Apple calendar on Lantern](apple.md), or [Seeing Lantern's calendar in another calendar app](subscribe.md).
