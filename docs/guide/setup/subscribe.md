---
title: "Seeing Lantern's calendar in another calendar app"
description: "Show the family's Lantern events in the calendar app you already use: Apple Calendar, Google Calendar, Proton, or Outlook."
sidebar:
  order: 14
---

This page puts Lantern's events into the calendar app you already use, such as the Calendar app on your phone, beside your work and personal events. Lantern publishes them as a **feed**: a private link that calendar apps check for changes. The feed only shows events. You still add and change them in Lantern.

**What you need first:**
- you signed in to Lantern as an adult or admin;
- a calendar app that can subscribe to a calendar by its link: Apple Calendar, Google Calendar, Proton Calendar, Outlook, Thunderbird, and most others can.

**Where the calendar app can reach Lantern matters.** Apple's apps check the feed from the device they're on, so that device needs to reach Lantern. With the Tailscale setup in [Set up a secure address](../start/https.md), it needs Tailscale on. Google and Proton check the feed from their own servers on the internet, which can't reach Lantern behind Tailscale. For them, Lantern needs an address on the internet. See [Reverse proxy and HTTPS](../reverse-proxy.md).

## Make a feed

1. In the sidebar, choose **Calendar feeds**.

   You see **Calendar feeds**.

2. Choose **Make a feed**.

   You see **New feed**.

3. Type a **Name**, such as "Lantern family". It's the calendar's name in your calendar app.
4. Under **Whose events**, choose **Whole family**, or **Some of us** and choose the **Members**.
5. Leave **Include subscribed calendars** off, unless you need it. If one of Lantern's calendars comes from Google and you add the feed to Google, every event would show twice.
6. Leave **Include notes** off, unless the people with the link should read events' notes.
7. Choose **Make the feed**.

   You see **Your feed's link**, with **Copy**, **Open in calendar app**, and a code to scan with a phone or tablet. Lantern shows the link only now.

8. Copy the link, or keep this open while you add it to your calendar app (below). Then choose **Done**.

Anyone with the link can see the feed's events, so keep it like a password.

## Add it to your calendar app

**On an iPhone or iPad:** scan the code with the camera, or open the link on the device, and tap **Subscribe**.

**On a Mac:**

1. In **Calendar**, choose **File → New Calendar Subscription**.
2. Paste the link, and click **Subscribe**.
3. Set **Auto-refresh** to how often it checks, such as every 15 minutes, and click **OK**.

**In Google Calendar,** on a computer:

1. Beside **Other calendars**, choose **+**, then **From URL**.
2. Paste the link, and choose **Add calendar**.

   The calendar shows under **Other calendars**, and in Google's mobile apps too. Google checks it on its own schedule, which can take several hours.

**In Proton Calendar,** on the web:

1. Open **Settings → All settings → Calendars**.
2. Under **Other calendars**, choose **Add calendar from URL**, and paste the link.

   Proton says it checks calendars from other services every 4 to 16 hours.

**In another app,** such as Outlook or Thunderbird, look for "subscribe to a calendar" or "add calendar from URL", and paste the link.

## What's in a feed

The events on Lantern's own calendars, its holidays, and birthdays, from a year ago onwards, with repeating events as series. A feed for some members has their events, including those member rules give them, their birthdays, and the holidays everyone shares. Events someone hid, calendars hidden in **Settings → Calendars**, meals, and to-dos aren't in any feed.

## Change or stop a feed

In **Calendar feeds**, choose the feed. You see when a calendar app last fetched it.

- **Get a new link:** for a link that went somewhere it shouldn't, or that you lost. The old link stops working at once, and you add the new one to your apps again.
- **Revoke the feed:** the link stops working in every app, and the feed leaves the list.

## Common problems

- **The calendar app says it can't reach the link.** Lantern isn't reachable from where that app checks. If it checks from your own device, turn Tailscale on there. For Google and Proton, Lantern needs an address on the internet ([Reverse proxy and HTTPS](../reverse-proxy.md)).
- **An event I added in Lantern isn't in my calendar app yet.** The app hasn't checked again. Apple's apps follow their **Auto-refresh**. Google and Proton can take hours.
- **Every event shows twice.** The feed includes a calendar that already comes from that app. Turn off **Include subscribed calendars** in the feed.
- **I lost the link.** Choose the feed, then **Get a new link**, and add the new one to your apps.
- **There's no Calendar feeds in the sidebar.** You're signed in as a child. Adults and admins make feeds.

**Next:** [Setting up the household's inbox](inbox.md).
