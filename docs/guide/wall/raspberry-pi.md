---
title: "A Raspberry Pi as a wall screen"
description: "Turn a Raspberry Pi and a screen into a wall display that starts Lantern by itself and looks after itself."
sidebar:
  order: 3
---

A Raspberry Pi is a small, cheap computer that fits behind a screen. With Lantern's display image on its memory card, it starts straight into Lantern, full screen, comes back by itself after a power cut, and installs its own security updates. Lantern keeps running on your server. The Pi only shows it.

**What you need first:**
- a Raspberry Pi 4 (2 GB or more) or a Raspberry Pi 5, with its official power supply;
- a screen: one with HDMI, or the official Raspberry Pi Touch Display 2;
- a microSD card of 16 GB or more, and a computer that can write to it;
- [Raspberry Pi Imager](https://www.raspberrypi.com/software/) on that computer;
- Lantern's secure address ([Set up a secure address](../start/https.md));
- a Linux computer to make the display image on, with Git, `xz`, [Bun](https://bun.sh), Docker running as root, and about 30 GB free.

The display image isn't available to download yet, so you make it first, which takes about an hour. If that's more than you want to do, use a mini PC or a tablet ([Choosing a wall screen](../displays.md)).

## Make the display image

On the Linux computer, download Lantern's files and make the image:

```sh
git clone --depth 1 --branch main https://github.com/lantern-home-gh/lantern-web.git lantern-files
lantern-files/scripts/build-pi-image.sh 1.0.0
```

When it's done, `lantern-display-1.0.0-arm64.img.xz` is in the folder `lantern-files/out/pi-image`.

## Write the memory card

1. Copy the image, `lantern-display-1.0.0-arm64.img.xz`, to the computer with Raspberry Pi Imager, unless you made it there.
2. Put the microSD card in your computer, and open Raspberry Pi Imager.
3. Under **Choose Device**, choose your Pi.
4. Under **Choose OS**, choose **Use custom**, and pick the image you made.
5. Under **Choose Storage**, choose the microSD card.
6. Choose **Next**. When Imager offers to change settings, choose **Edit settings**:
   - set a user name and password of your own;
   - set your Wi-Fi network and password, unless the Pi will use a network cable;
   - turn on SSH on the **Services** tab only if you want to reach the Pi from another computer.
7. Save the settings, and choose **Yes** to write the card.

   Imager writes and checks the card. It takes a few minutes.

## Point it at your Lantern

8. Take the card out and put it back in your computer.

   A drive called `bootfs` appears.

9. On `bootfs`, open the file `lantern.txt` in a text editor.
10. After `server=`, put Lantern's address, the one you open the app at:

    ```text
    server=https://lantern-server.tail1234.ts.net
    ```

11. For a screen on its side or upside down, change `rotate=0` to `90`, `180`, or `270`. If the picture comes out upside down, use the other quarter turn.
12. Save the file, and eject the card.

## Start it and pair it

13. Put the card in the Pi, connect the screen, and plug in the power.

    Within about a minute and a half, the screen shows **Pair this display** with a code. If Lantern uses Tailscale, it shows an error instead until step 15.

14. If Lantern has a web address of its own, skip to step 17.
15. Plug in a keyboard, press **Ctrl+Alt+F2**, and sign in with the user from step 6. Install Tailscale, following [Tailscale's guide for Linux](https://tailscale.com/download/linux), then connect it, and open the link it shows on another device to sign in with your Tailscale account:

    ```sh
    sudo tailscale up
    ```

16. Restart the Pi with `sudo reboot`.

    The screen shows **Pair this display** with a code.

17. Pair it from your phone, tablet, or computer: **Displays → Pair a display**, then the code and a name ([Put Lantern on the wall](../start/wall.md#pair-it)).

    The screen shows Lantern's Home.

To change the address or the rotation later, edit `lantern.txt` on the card the same way, then start the Pi again.

## What it does by itself

- Starts Lantern at power-on, and starts the browser again if it ever closes.
- Restarts the Pi if it hangs.
- Installs security updates every day, and restarts at 4:00 when one needs it.
- Keeps its logs in memory, to spare the memory card.
- Connects only to Debian's and Raspberry Pi's updates and your Lantern. The browser's background services are off.
- Never blanks the screen. Use night mode for the dark hours ([Using a wall display](../use/displays.md#night-mode)).

## Common problems

- **The screen shows how to set the server.** `lantern.txt` has no address after `server=`. Do steps 8 to 12 again.
- **The screen shows an error page instead of Lantern.** The Pi can't reach Lantern. Check the Wi-Fi name and password from step 6, or the cable, and that Tailscale is connected.
- **The Pi freezes now and then, or shows a lightning bolt.** Its power supply is too weak. Use the official one.
- **The picture or touch is the wrong way round.** Use the other quarter turn in `rotate=`: **90** instead of **270**, or the other way.

**Next:** [A screen nobody touches](no-touch.md).
