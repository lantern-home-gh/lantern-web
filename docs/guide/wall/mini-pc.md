---
title: "A mini PC as a wall screen"
description: "Turn a mini PC, or any small computer, into a wall display that starts Lantern by itself and looks after itself."
sidebar:
  order: 2
---

A mini PC behind a monitor or a TV makes a big, reliable wall display. With Lantern's display package, it starts straight into Lantern, full screen, with no desktop, comes back by itself after a power cut, and installs its own security updates. Lantern itself keeps running on your server. The mini PC only shows it.

**What you need first:**
- a mini PC, a NUC, or an old laptop, with a screen, and a keyboard for setting it up;
- a USB stick of 2 GB or more, and another computer to prepare it;
- Lantern's secure address ([Set up a secure address](../start/https.md));
- your Lantern server, or another computer with Docker and Git, to make the display package on.

## Install Debian

1. Download Debian 13's "netinst" image from [debian.org](https://www.debian.org/distrib/netinst), and write it to the USB stick, for example with [balenaEtcher](https://etcher.balena.io).
2. Start the mini PC from the USB stick, and follow the installer.
3. At **Software selection**, untick **Debian desktop environment** and **GNOME**. Keep **standard system utilities**. Tick **SSH server** only if you want to reach the mini PC from another computer.
4. Finish the installer, remove the USB stick, and restart.

   You see a text login prompt.

5. Sign in with the user you made during the install.

## Connect it to Tailscale

Skip this if Lantern has a web address of its own ([Reverse proxy and HTTPS](../reverse-proxy.md)).

6. Install Tailscale, following [Tailscale's guide for Linux](https://tailscale.com/download/linux).
7. Connect it, and open the link it shows on another device to sign in with your Tailscale account:

   ```sh
   sudo tailscale up
   ```

## Install Lantern's display package

The package isn't available to download yet, so you make it first. It takes a minute or two.

8. On your Lantern server, download Lantern's files and make the package:

   ```sh
   git clone --depth 1 --branch main https://github.com/lantern-home-gh/lantern-web.git lantern-files
   lantern-files/scripts/build-display-package.sh 1.0.0
   ```

   The last line says `Built out/display/lantern-display_1.0.0_all.deb`.

9. Find `lantern-display_1.0.0_all.deb` in the folder `lantern-files/out/display`.
10. Copy that file onto the mini PC, for example on a USB stick.
11. Install it, with your package's name:

    ```sh
    sudo apt install ./lantern-display_1.0.0_all.deb
    ```

    It asks for **Lantern server address**.

12. Type Lantern's address, the one you open the app at, such as `https://lantern-server.tail1234.ts.net`.
13. It asks for **Screen rotation, in degrees**. Choose **0** for a screen the usual way up.

    It installs the browser it needs, and finishes.

14. Restart:

    ```sh
    sudo reboot
    ```

    The mini PC starts straight into Lantern, showing **Pair this display** with a code.

15. Pair it from your phone, tablet, or computer: **Displays → Pair a display**, then the code and a name ([Put Lantern on the wall](../start/wall.md#pair-it)).

    The screen shows Lantern's Home.

## Change the address or turn the screen

1. Plug in a keyboard, press **Ctrl+Alt+F2**, and sign in.
2. Run:

   ```sh
   sudo dpkg-reconfigure lantern-display
   ```

3. Answer **Lantern server address** and **Screen rotation, in degrees** again. For a screen on its side, choose **90** or **270**. If the picture comes out upside down, choose the other one. Touch turns with the picture.

   The display restarts with the new settings.

## What it does by itself

- Starts Lantern at power-on, and starts the browser again if it ever closes.
- Restarts the mini PC if it hangs, on most Intel and AMD mini PCs.
- Installs security updates every day, and restarts at 4:00 when one needs it.
- Connects only to Debian's updates and your Lantern. The browser's background services are off.
- Never blanks the screen. Use night mode for the dark hours ([Using a wall display](../use/displays.md#night-mode)).

To have it come back after a power cut, turn on the mini PC's own setting for that, often **Restore on AC power loss** in its BIOS settings.

## Another computer

Any Linux computer with the Chromium browser can be a wall screen without the package. Set Chromium to start full screen at Lantern's `/display` address when the computer starts, such as with your desktop's autostart and `chromium --kiosk https://lantern-server.tail1234.ts.net/display`. Turn off the screen's sleep, and let Lantern's night mode dim it.

## Common problems

- **The screen says the server address isn't set.** Run `sudo dpkg-reconfigure lantern-display` (above), and type the address.
- **The screen shows an error page instead of Lantern.** The mini PC can't reach Lantern. Check its network cable or Wi-Fi, and that Tailscale is connected (`tailscale status`).
- **The picture or touch is the wrong way round.** Choose the other quarter turn: **90** instead of **270**, or the other way.
- **I want the console back.** Run `sudo apt purge lantern-display`. The mini PC starts to its login prompt again.

**Next:** [A Raspberry Pi as a wall screen](raspberry-pi.md).
