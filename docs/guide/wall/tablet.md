---
title: "A tablet on the wall"
description: "Turn an iPad, an Android tablet, or a Fire tablet into the family's wall display, locked to Lantern."
sidebar:
  order: 1
---

A tablet is the quickest wall display. It has a touch screen, and you may already have one. This page locks it to Lantern, so it shows nothing else and stays awake.

**What you need first:**
- the tablet, connected to Tailscale like your other devices ([Set up a secure address](../start/https.md));
- the tablet paired with Lantern ([Put Lantern on the wall](../start/wall.md)), or ready to pair;
- a stand or wall mount, and its charger within reach.

## An iPad

1. In Safari, open Lantern's address with `/display` at the end, such as `https://lantern-server.tail1234.ts.net/display`.
2. Tap Share, the square with an arrow pointing up, then **Add to Home Screen**, then **Add**.

   Lantern's icon appears on the Home Screen.

3. Open Lantern from that icon, and pair it if you haven't ([Put Lantern on the wall](../start/wall.md)).
4. Open **Settings → Display & Brightness → Auto-Lock**, and choose **Never**.
5. Open **Settings → Accessibility → Guided Access**, turn it on, and set a passcode under **Passcode Settings**.
6. Open Lantern from its icon again, and triple-click the top button (or the Home button, on an iPad that has one).
7. Tap **Start**.

   The iPad stays on Lantern. To leave, triple-click again and type the Guided Access passcode.

## An Android or Fire tablet

1. Install a kiosk browser app from Google Play on Android, or the Amazon Appstore on a Fire tablet. Look for one that shows a single website full screen, keeps the screen on, and starts by itself when the tablet turns on.
2. In the app's settings, set its start page to Lantern's address with `/display` at the end, such as `https://lantern-server.tail1234.ts.net/display`.
3. Turn on its options to keep the screen on and to start when the tablet starts.
4. Open the app.

   You see **Pair this display** with a code, or Lantern's Home if it's paired. Pair it if you haven't ([Put Lantern on the wall](../start/wall.md)).

5. Lock the app to the screen as its instructions say, so the family can't leave it by mistake.

## Common problems

- **The screen goes dark.** Set the tablet's own sleep or auto-lock to never. Lantern keeps the screen awake only while it's open over a secure address.
- **The tablet shows Pair this display again.** It was revoked in **Displays**, or its browser data was cleared. Pair it again.
- **The iPad left Lantern.** Guided Access wasn't started, or was ended. Do steps 6 and 7 again.
- **The tablet can't reach Lantern.** Check Tailscale is connected on it. Some kiosk browsers need Tailscale set to start with the tablet too.

**Next:** [A mini PC as a wall screen](mini-pc.md).
