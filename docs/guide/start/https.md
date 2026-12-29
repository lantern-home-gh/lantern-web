---
title: "Set up a secure address"
description: "Give Lantern a secure address with Tailscale, so your family can open it at home or away, notifications work, and wall screens stay awake."
sidebar:
  order: 6
---

This page gives Lantern a secure address, starting with `https://`, using Tailscale. With it, your family can open Lantern from anywhere, notifications work, and a wall screen stays awake. Nothing is opened up to the internet. Only devices you've signed in to Tailscale can reach Lantern.

**What you need first:**
- Lantern installed and set up ([Install Lantern Home](install.md), [Set up your household](set-up.md));
- a terminal on the server;
- a free Tailscale account, which you make in step 1;
- the phones, tablets, and computers your family will use, to install Tailscale on.

## Why it matters

Over a plain `http://` address, browsers turn off what a family hub depends on. Lantern says so on every page, under **Lantern needs HTTPS**:
- working offline, and installing Lantern as an app;
- notifications;
- keeping the wall display's screen awake.

## Put the server on Tailscale

1. Install Tailscale on the server, following [Tailscale's guide for Linux](https://tailscale.com/download/linux).
2. Connect the server to Tailscale:

   ```sh
   sudo tailscale up
   ```

   You see a link starting with `https://login.tailscale.com/`.

3. Open that link in a browser, and sign in to Tailscale, or make an account.

   The terminal says the server is connected, and the server appears in Tailscale's admin console.

## Turn on secure addresses

4. Open the [DNS page of Tailscale's admin console](https://login.tailscale.com/admin/dns).
5. If **MagicDNS** is off, turn it on.
6. Under **HTTPS Certificates**, choose **Enable HTTPS**, and confirm.

   Tailscale notes that machine names are published in a public list of certificates. Rename the server first in the admin console if its name is private, such as your family's surname.

## Serve Lantern securely

7. On the server, tell Tailscale to serve Lantern:

   ```sh
   sudo tailscale serve --bg localhost:3000
   ```

   You see Lantern's new address, such as `https://lantern-server.tail1234.ts.net/`. Write it down, without the `/` at the end. It keeps working after the server restarts.

8. Go to the `lantern` folder you made when installing, and open its settings file. If you made it in your home folder:

   ```sh
   cd ~/lantern && nano .env
   ```

9. Change the `APP_BASE_URL=` line to the new address:

   ```text
   APP_BASE_URL=https://lantern-server.tail1234.ts.net
   ```

10. Change the `APP_PUBLISH=` line to this, so the old plain address stops working:

    ```text
    APP_PUBLISH=127.0.0.1:3000
    ```

11. Save with **Ctrl+O** and **Enter**, and close the editor with **Ctrl+X**.
12. Restart Lantern with the new settings:

    ```sh
    docker compose up -d
    ```

    You see Lantern's parts start again, as when you installed it.

## Open Lantern at its new address

13. On your phone or tablet, install the **Tailscale** app from the App Store or Google Play. On a computer, get it from [Tailscale's download page](https://tailscale.com/download). Sign in with the same Tailscale account.
14. In that device's browser, open Lantern's new address.

    You see **Welcome home**, Lantern's sign-in page, with no notice about HTTPS.

15. Sign in with your email and password.

Every phone, tablet, and computer that opens Lantern needs Tailscale, signed in to your Tailscale account. To give another adult their own Tailscale login, invite them from Tailscale's admin console.

If you'd rather use a web address of your own, such as `lantern.example.com`, with a reverse proxy such as Caddy or Traefik, see [Reverse proxy and HTTPS](../reverse-proxy.md) instead.

## Common problems

- **`tailscale serve` says HTTPS isn't enabled.** Steps 4 to 6 aren't done yet. Turn on MagicDNS and HTTPS certificates, then run step 7 again.
- **A device can't open the address.** Check Tailscale is connected on it, and signed in to the same account as the server.
- **Lantern opens, but you can't sign in, or it signs you straight out.** `APP_BASE_URL` doesn't match the address in the browser exactly. Check it starts with `https://` and has no `/` at the end, then run step 12 again.
- **The old `http://` address still opens.** `APP_PUBLISH` wasn't changed, or Lantern wasn't restarted. Check step 10, then run step 12 again.
- **You were signed out.** That's expected once, after changing the address. Sign in again at the new one.

**Next:** [Put Lantern on the wall](wall.md).
