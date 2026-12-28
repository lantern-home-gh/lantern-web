---
title: "Choosing a wall screen"
description: "Which screen to use for the family's wall display, a tablet, a mini PC, or a Raspberry Pi, and how to keep it going for years."
sidebar:
  order: 6
---

Any screen with a modern web browser can be Lantern's wall display. This page helps you choose one, and keep it going for years. [Put Lantern on the wall](start/wall.md) covers the basics of pairing any screen.

**What you need first:** Lantern set up with a secure address ([Reach Lantern from every phone](start/https.md)). Over a plain address, a wall screen can't stay awake.

## Which screen

|Screen|Good for|You'll need|
|---|---|---|
|**A tablet**|The quickest start: an iPad or Android tablet you already have, on a stand or a wall mount.|A kiosk browser app on Android, or Guided Access on an iPad ([A tablet on the wall](wall/tablet.md)).|
|**A mini PC**|A bigger screen, such as a monitor or a TV, with a small computer behind it that boots straight into Lantern.|To install Debian Linux and Lantern's display package, from a USB stick ([A mini PC as a wall screen](wall/mini-pc.md)).|
|**A Raspberry Pi**|The same, cheaper and smaller, behind a monitor or the official touch display.|A microSD card and Raspberry Pi Imager on your computer ([A Raspberry Pi as a wall screen](wall/raspberry-pi.md)).|
|**Any computer**|An old laptop or desktop you already have.|A browser that opens full screen at start-up ([A mini PC as a wall screen](wall/mini-pc.md#another-computer)).|

A touch screen lets the family tick off chores and add to lists right there. A plain monitor works too, as a screen nobody touches, behind a mirror or high on a wall ([A screen nobody touches](wall/no-touch.md)).

The mini PC and the Raspberry Pi set themselves up to come back on their own after a power cut, keep themselves updated, and never show anything but Lantern. A tablet needs more looking after.

## Keep it going

- **Where:** at eye height where the family passes, out of direct sunlight, with the cable run down the wall. A Raspberry Pi or a small mini PC can sit behind the screen, on the screen's mounting holes.
- **Power:** use the official power supply for a Raspberry Pi (5 V 3 A for a Pi 4, 5 V 5 A for a Pi 5). A weak one causes freezes and a damaged memory card.
- **Overnight:** turn on night mode in the display's settings, so the screen dims or goes black while everyone sleeps ([Using a wall display](use/displays.md#night-mode)). On an OLED screen, choose **Black**, to avoid burn-in.
- **Tablet batteries:** a tablet on its charger day and night can swell its battery over months. Plug the charger into a smart plug that switches it on and off through the day, or use a screen with no battery.
- **Updates:** when Lantern is updated, each display reloads itself at its next quiet moment. Nothing to do.

## Common problems

- **The screen goes dark after a while.** The device's own sleep setting is shorter than Lantern's. Set it to never, or its longest. A mini PC or Raspberry Pi with Lantern's package never blanks.
- **The display shows "Lantern needs HTTPS".** It was opened at a plain `http://` address. Use the secure one.
- **The display shows yesterday's things.** It lost its connection. It shows what it last saw, and catches up when it's back. Check the screen's Wi-Fi.

**Next:** [A tablet on the wall](wall/tablet.md).
