---
title: "Use Lantern on your phone or tablet"
description: "Put Lantern on your phone or tablet's Home Screen like an app, and turn on reminders and notifications."
sidebar:
  order: 8
---

This page puts Lantern on your phone or tablet like an app, so it opens from its own icon and keeps working when the signal drops, and turns on notifications for reminders and reward requests.

**What you need first:**
- Lantern's secure address ([Set up a secure address](https.md)), and Tailscale on the device;
- a login: yours from setup, or one an admin gave you ([Add your family](family.md)).

Each person does this on their own devices.

## Sign in

![Lantern on a phone: Home with today's events, tonight's dinner, and the Grocery list, and Home, Calendar, Chores, Lists, and More along the bottom](./images/phone.webp)

On a computer, Home's **Getting started** card has **Get Lantern on your phone**. Choose it for a code to scan with your phone or tablet's camera, which opens Lantern's address, and these same steps in short.

1. In your device's browser (Safari on an iPhone or iPad), open Lantern's address, or scan the code from **Get Lantern on your phone**.

   You see **Welcome home**.

2. Type your **Email** and **Password**, and choose **Sign in**.

   You see Home, with a greeting and your name.

## Add it to your Home Screen

**On an iPhone or iPad:**

3. In Safari, choose Share, the square with an arrow pointing up.
4. Choose **Add to Home Screen**, then **Add**.

   Lantern's icon appears on your Home Screen.

**On Android:**

3. In Chrome, open the menu, the three dots at the top right.
4. Choose **Install app** or **Add to Home screen**, then confirm.

   Lantern's icon appears on your Home screen.

From now on, open Lantern from its icon. It opens full screen, like an app, and shows what you last saw when there's no connection, saving what you check off until it's back.

## Turn on notifications

Lantern can remind you before events and when your chores are due, and tell adults when a child asks for a reward. Nothing is sent until you turn it on, on each device.

5. Open Lantern from its Home Screen icon. On an iPhone or iPad, notifications only work from the icon, not in a Safari tab.
6. Open the sidebar with the menu button at the top left. On a tablet, it may already be open.
7. At the bottom of the sidebar, choose your name.

   A menu opens, with **Theme**, **More**, and **Sign out**.

8. Choose **More**.

   You see **More**, with **Appearance**, **Your buddy**, **Notifications**, **Password**, and **Phones**.

9. Choose **Notifications**.

   You see **This device**, and "Notifications are off on this device."

10. Choose **Turn on**.

    Your device asks whether Lantern may send notifications.

11. Allow it.

    You see "Notifications are on for this device", and **What this device gets** below.

12. Under **What this device gets**, turn on the kinds you want, such as **Event reminders** and **Your chore reminders**. Each one starts off.
13. Choose **Send a test notification**.

    Within a few seconds, a notification from Lantern arrives. If Lantern is open, it may only show in the notification centre.

Signing out turns notifications off on that device, so the next person to sign in there doesn't get yours.

By default, a notification says only what kind it is, such as an event reminder, since it passes through Apple's or Google's push service on its way. To have it name the event, chore, or reward, turn on **Say what it's about**.

**On a computer**, open **More** the same way, and turn notifications on in Chrome, Edge, Firefox, or Safari. There's no need to install Lantern first. Wall displays don't get notifications.

## Your own settings

**More** is also where you change your **Password**, choose **Your buddy**, a drawing to show instead of your initial, and choose how Lantern looks on this device, under **Appearance**.

## Refresh a screen

At the top of a screen, pull down and let go when it says **Release to refresh**. Lantern fetches the latest from your household's server without leaving the screen. If Lantern was updated on the server, the page reloads with the new version. With no connection, it says **Offline** and keeps what you see.

## Common problems

- **"On an iPhone or iPad, add Lantern to the Home Screen first."** Notifications only work when Lantern is opened from its icon. Do steps 3 and 4, then open Lantern from the icon and start again at step 6.
- **"Notifications are blocked for Lantern in this browser's settings."** Your device was told no. Allow notifications for Lantern in the device's settings, under Notifications, then come back to **Notifications** in Lantern.
- **There's no Install app or Add to Home Screen.** Lantern was opened at a plain `http://` address. Open its secure address instead.
- **The test arrives, but reminders don't.** Each kind is turned on separately, on each device. Check **What this device gets**.
- **Nothing arrives at all.** Check the device isn't on Do Not Disturb or a Focus. Notifications travel through Apple's, Google's, or Mozilla's push service, so the server needs to reach the internet. If your network limits what the server can reach, allow `*.push.apple.com`, `fcm.googleapis.com`, and `updates.push.services.mozilla.com`.

**You're set up.** Find out what each part of Lantern does, starting with [the calendar](../use/calendar.md).
