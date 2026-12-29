---
title: "Put Lantern on the wall"
description: "Turn a tablet or any screen with a web browser into the family's wall display, and pair it with Lantern."
sidebar:
  order: 7
---

This page turns a screen into the family's display: Lantern full screen, showing today, the week, chores, meals, and lists, where everyone can see it. It works with a tablet, or any screen with a web browser.

**What you need first:**
- Lantern's secure address ([Set up a secure address](https.md)). Over a plain address, the screen can't stay awake;
- the screen: a tablet, or a computer or TV with a web browser, connected to Tailscale like your other devices;
- another device, such as your phone or computer, signed in to Lantern as an admin.

For a screen that's only ever a display, such as a mini PC or a Raspberry Pi behind a monitor, see [Choosing a wall screen](../displays.md). Those can start Lantern by themselves.

## Show the pairing code

1. On the screen, open the web browser, and go to Lantern's address with `/display` at the end, such as `https://lantern-server.tail1234.ts.net/display`.

   You see **Pair this display**, with a six-character code, such as `6F65FC`. A new code appears by itself every 10 minutes.

   ![A screen not paired yet: Pair this display, with a six-character code](./images/pairing.webp)

## Pair it

2. On your other device, in Lantern's sidebar, choose **Displays**.

   You see **Add a display or kiosk**, or the displays you've paired before.

3. Choose **Pair a display**.

   You see **Pair a display**, with **Code** and **Name**.

4. Type the code from the screen into **Code**.
5. Type a name for the display into **Name**, such as "Kitchen".
6. Choose **Pair**.

   The display shows in your list, with **Settings**, **Rename**, and **Revoke** beside it.

   ![Displays in the app: a display named Kitchen, with Settings, Rename, and Revoke beside it, and Pair a display at the top](./images/displays.webp)

7. Look at the screen.

   Within a few seconds, it shows Lantern's Home: the date and time at the top, a chip for each family member, and today's cards. Along its side are **Home**, **Calendar**, **Chores**, **Meals**, **Lists**, **To-dos**, and **Photos**.

## Keep it on the screen

A tablet should stay on Lantern, with nothing else in the way:

- **iPad:** in Safari, choose Share, then **Add to Home Screen**, and open Lantern from its new icon. Then turn on Guided Access, in the iPad's Settings under Accessibility, to keep it on Lantern.
- **Android or Fire tablet:** install a kiosk browser app, one that shows a single site full screen and keeps the screen on, and point it at Lantern's `/display` address.

Leave the device's own screen sleep on its longest setting. Lantern keeps the screen awake while it's open, and its **Night mode** dims it on a schedule. Set it in **Displays**, with **Settings** beside the display.

## Grown-up actions on the display

Anyone can check off chores on the display. For things like planning a meal, the display asks who you are. Tap your picture, then type your PIN. It stays unlocked for a few minutes. PINs are set in [Add your family](family.md).

[Using a wall display](../use/displays.md) has the rest: what each part shows, night mode, the screensaver, and each display's settings.

## Common problems

- **"That code isn't valid any more. Ask the display for a new one."** The code expired, or was typed wrong. Type the code the screen shows now.
- **The screen shows "Lantern needs HTTPS".** It was opened at the plain `http://` address. Open its secure address instead ([Set up a secure address](https.md)).
- **The screen goes dark after a while.** The device's own sleep setting is shorter than Lantern's. Set it to its longest, or to never, in the device's settings.
- **"No adult or admin has a PIN yet."** Nobody has a PIN to unlock the display with. Set one in **Settings → Family** ([Add your family](family.md)).
- **The display stopped showing Lantern, back at "Pair this display".** It was revoked in **Displays**. Pair it again with the new code.

**Next:** [Use Lantern on your phone or tablet](phone.md).
