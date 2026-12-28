---
title: "Reverse proxy and HTTPS"
description: "Give Lantern a web address of your own, such as lantern.example.com, with HTTPS through Caddy or Traefik."
sidebar:
  order: 5
---

Getting started gives Lantern a secure address through Tailscale, which keeps it private to your own devices ([Reach Lantern from every phone](start/https.md)). This page is the other way: a web address of your own, such as `lantern.example.com`, reachable from anywhere without Tailscale, with HTTPS from a **reverse proxy**, a program that takes the web's secure requests and passes them to Lantern.

You need this for Google Calendar or Proton to read Lantern's calendar feed, or to link with a household that isn't in your Tailscale network. It's more work, and it puts Lantern's sign-in page on the internet, so every login needs a strong password.

**What you need first:**
- Lantern installed ([Install Lantern Home](start/install.md));
- a domain name you own, with a DNS record pointing your chosen name, such as `lantern.example.com`, at your home's public internet address;
- your router forwarding ports 80 and 443 to the server;
- a terminal on the server.

**Never forward port 3000 itself.** Only the reverse proxy should reach Lantern.

## With Caddy

Caddy gets and renews the HTTPS certificate by itself.

1. Install Caddy on the server, following [Caddy's install guide](https://caddyserver.com/docs/install) for your system.
2. Open Caddy's settings file:

   ```sh
   sudo nano /etc/caddy/Caddyfile
   ```

3. Replace what's there with this, with your own name:

   ```caddyfile
   lantern.example.com {
   	reverse_proxy 127.0.0.1:3000
   }
   ```

4. Save with **Ctrl+O** and **Enter**, and close the editor with **Ctrl+X**.
5. Reload Caddy:

   ```sh
   sudo systemctl reload caddy
   ```

   Caddy fetches a certificate for your name. It takes a few seconds.

6. Find the address range of Lantern's network, so Lantern can tell who's who behind Caddy:

   ```sh
   docker network inspect lantern_default -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}'
   ```

   You see something like `172.18.0.0/16`.

7. Open Lantern's settings file:

   ```sh
   cd ~/lantern && nano .env
   ```

8. Change these three lines, with your own name and the range from step 6:

   ```text
   APP_BASE_URL=https://lantern.example.com
   APP_PUBLISH=127.0.0.1:3000
   APP_TRUST_PROXY=172.18.0.0/16
   ```

9. Save, close the editor, and restart Lantern:

   ```sh
   docker compose up -d
   ```

10. In a browser, open your address, such as `https://lantern.example.com`.

    You see **Welcome home**, Lantern's sign-in page, with no notice about HTTPS. Everyone signs in again once, at the new address.

## With Traefik

For a Traefik you already run in Docker, with a certificate resolver (here `letsencrypt`), an entry point for HTTPS (here `websecure`), and a network of its own (here `traefik`).

1. In the `lantern` folder, make a file called `docker-compose.override.yml`, which Docker adds to Lantern's own, so that one stays as it came:

   ```sh
   cd ~/lantern && nano docker-compose.override.yml
   ```

2. Put this in it, with your own name and Traefik's names:

   ```yaml
   services:
     web:
       networks: [default, traefik]
       labels:
         - traefik.enable=true
         - traefik.docker.network=traefik
         - traefik.http.routers.lantern.rule=Host(`lantern.example.com`)
         - traefik.http.routers.lantern.entrypoints=websecure
         - traefik.http.routers.lantern.tls.certresolver=letsencrypt
         - traefik.http.services.lantern.loadbalancer.server.port=3000

   networks:
     traefik:
       external: true
   ```

3. Save and close it.
4. Find the address range of Traefik's network:

   ```sh
   docker network inspect traefik -f '{{range .IPAM.Config}}{{.Subnet}} {{end}}'
   ```

5. In `.env`, set `APP_BASE_URL` to your address, `APP_PUBLISH=127.0.0.1:3000`, and `APP_TRUST_PROXY` to the range from step 4, as in the Caddy steps.
6. Restart Lantern with `docker compose up -d`, and open your address.

## Another reverse proxy

Any reverse proxy works if it:
- passes requests to `127.0.0.1:3000`, or to `web:3000` from a container on Lantern's network;
- passes `/api/v1/stream` through as it comes, without holding it back. Every screen keeps that one request open, and changes arrive through it. Lantern sends something every 25 seconds, so an idle timeout of a minute or more is enough;
- lets a request take at least two minutes, if you use AI on your own computer;
- accepts only TLS 1.2 or later.

Lantern adds its own security headers, so the proxy needn't.

## Common problems

- **The browser says the connection isn't private, or Caddy logs a certificate error.** Caddy couldn't prove the name is yours. Check the DNS record points at your home's public address, and that ports 80 and 443 reach the server.
- **Lantern opens, but you can't sign in, or it signs you straight out.** `APP_BASE_URL` doesn't match the address in the browser exactly. Check it starts with `https://` and has no `/` at the end, then run `docker compose up -d`.
- **Changes on one device take a long time to show on another.** The proxy is holding back `/api/v1/stream`. Caddy and Traefik don't. Another proxy needs streaming turned on for it.
- **Everyone's sign-ins seem slowed together after a few wrong passwords.** `APP_TRUST_PROXY` is empty or wrong, so Lantern sees every sign-in as coming from the proxy. Set it to the range from step 6. Never set it to everything (`0.0.0.0/0`).
- **The old `http://` address still opens.** `APP_PUBLISH` wasn't changed to `127.0.0.1:3000`, or Lantern wasn't restarted.

**Next:** [Choosing a wall screen](displays.md).
