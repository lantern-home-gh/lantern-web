---
title: "Showing a school, club, or other calendar"
description: "Show any calendar with a subscription link on Lantern: school terms, sports fixtures, a club's events, Outlook, or Cozi."
sidebar:
  order: 13
---

Many schools, clubs, and teams publish their calendar as a link you can subscribe to, so their dates show in your own calendar. This page puts one on Lantern, beside the family's events. Published Outlook calendars and Cozi work the same way.

**What you need first:**
- the calendar's subscription link: on the school's, club's, or team's website, look for "Subscribe", "Add to calendar", "iCal", or "ICS";
- you signed in to Lantern as an admin.

For Google, Apple, or Proton calendars, see their own pages: [Google](google.md), [Apple](apple.md), [Proton](proton.md).

## Copy the link

1. On the website, find the subscription link, and copy it. Copy the link itself, rather than downloading a file.

   It ends in `.ics`, or starts with `webcal://`.

## Subscribe in Lantern

2. In the sidebar, under **Settings**, choose **Calendars**.
3. Choose **Subscribe to a calendar**.

   You see **Subscribe to a calendar**.

4. Paste the link into **Calendar link**.

   Under **Where is the calendar?**, **Another calendar** is chosen for you.

5. Type a **Name**, such as "School terms", and choose a **Colour**.
6. Under **Usual members**, choose the people it's for, such as the children at that school. Leave it empty for something everyone shares.
7. Choose **Subscribe**.

   Lantern checks the link, then takes you back to **Calendars**, where the new calendar is listed. Its events are on the calendar straight away.

Lantern checks it for changes every 15 minutes. A school calendar rarely changes, so you can choose the calendar and set **Check for changes** to **Once a day**.

Its events can't be changed in Lantern. You can still choose who an event is for, hide one you don't need, or let a member rule fill in its people, such as "Football" for one child ([The calendar](../use/calendar.md#whose-event-it-is)).

## Common problems

Lantern shows what went wrong under the calendar's name in **Settings → Calendars**:

- **"That isn't a calendar link."** The link must start with `webcal://` or `https://`. Copy it again.
- **"That link doesn't lead to a calendar. Copy the calendar's own link, not a web page."** You copied the page the link is on. Look for the subscription link itself.
- **"That calendar needs a sign-in."** The calendar is private. Ask whoever runs it for a public subscription link.
- **"That calendar is too large to import."** It has too many events for Lantern. Ask for a smaller calendar, such as this year's only.
- **"That link leads into a private network, which Lantern doesn't fetch from."** The calendar is on a server inside your own home network, which Lantern doesn't reach unless you allow it. On the computer Lantern runs on, open the settings file in the `lantern` folder (`nano .env`), put that server's name after `APP_ALLOW_PRIVATE_FETCH=`, such as `APP_ALLOW_PRIVATE_FETCH=calendar.home.lan` (after a comma if the line already names something), save it, and run `docker compose up -d`.
- **"That calendar's server had a problem"** or **"didn't answer in time."** Lantern tries again by itself.

**Next:** [Seeing Lantern's calendar in another calendar app](subscribe.md).
