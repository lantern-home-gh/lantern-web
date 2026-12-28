---
title: "Install Lantern Home"
description: "Get Lantern Home running on your server, and find the setup token you need next."
sidebar:
  order: 2
---

This page gets Lantern running on your server. By the end, you'll open it in a browser and see its setup page.

**What you need first:**
- the server, with Docker and its Compose plugin installed ([Before you start](before-you-start.md));
- a terminal on the server, either sitting at it or connected to it from another computer with SSH;
- about 10 minutes, plus a few more for the first download.

## Download Lantern

1. Make a folder for Lantern, and go into it:

   ```sh
   mkdir lantern && cd lantern
   ```

   You see no message. Your terminal's prompt now ends in `lantern`.

2. Download Lantern's start file:

   ```sh
   curl -fLO https://raw.githubusercontent.com/lantern-home-gh/lantern-web/main/docker-compose.yml
   ```

   You see a short progress line, then the prompt again.

3. Download Lantern's settings file, saved as `.env`:

   ```sh
   curl -fL -o .env https://raw.githubusercontent.com/lantern-home-gh/lantern-web/main/.env.example
   ```

   You see another short progress line.

4. Check both files are there:

   ```sh
   ls -A
   ```

   You see `.env` and `docker-compose.yml`.

## Fill in the settings

Lantern needs four settings: two secret keys, its address, and where to download Lantern from.

5. Fill in the two secret keys. This command makes two long random codes and writes them into the settings file:

   ```sh
   sed -i "s/^APP_SECRET_KEY=.*/APP_SECRET_KEY=$(openssl rand -hex 32)/; s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$(openssl rand -hex 32)/" .env
   ```

   You see no message.

6. Find the server's address on your home network:

   ```sh
   hostname -I
   ```

   You see one or more addresses, such as `192.168.1.20 172.17.0.1`. The first one is usually the server's. Write it down.

7. Open the settings file in a text editor:

   ```sh
   nano .env
   ```

   You see the file, with an explanation above each setting.

8. Find the line `APP_BASE_URL=` near the top, and add the address people will open, with `http://` before it and `:3000` after it:

   ```text
   APP_BASE_URL=http://192.168.1.20:3000
   ```

9. Find the line `APP_IMAGE=` a little further down, and add where Lantern is downloaded from. `latest` means the newest version:

   ```text
   APP_IMAGE=ghcr.io/lantern-home-gh/lantern-web:latest
   ```

10. Save the file with **Ctrl+O**, then **Enter**. Then close the editor with **Ctrl+X**.

11. Check the four settings have values:

    ```sh
    grep -E '^(APP_BASE_URL|APP_IMAGE|APP_SECRET_KEY|POSTGRES_PASSWORD)=' .env
    ```

    You see four lines, each with something after the `=`.

**Keep the `.env` file safe**, and copy it whenever you copy Lantern's backups. Its secret key unlocks the passwords Lantern saves for you, such as the links to your calendars.

## Start Lantern

12. Start Lantern:

    ```sh
    docker compose up -d
    ```

    The first time, Docker downloads Lantern, which takes a few minutes. Then you see a line for each part of Lantern. `lantern-migrate-1` prepares the database first and ends in **Healthy**, then `lantern-postgres-1`, `lantern-web-1`, and `lantern-worker-1` end in **Started**. `lantern-migrate-1` keeps running afterwards, doing nothing, so tools that show your containers see Lantern as fully running.

13. Check Lantern is running:

    ```sh
    docker compose ps
    ```

    You see `postgres`, `web`, and `worker`, each **Up**. Within a minute, `web` says **(healthy)**.

## Get the setup token

14. Ask Lantern for its setup token:

    ```sh
    docker compose logs web | grep "setup token"
    ```

    You see one long line. It ends in `enter this setup token:` and then a code of 64 letters and numbers.

15. Copy the code after `setup token:`, and only the code. You'll paste it on the setup page.

## Open Lantern

16. On any computer, tablet, or phone connected to your home network, open a web browser and go to the address you put in `APP_BASE_URL`, such as `http://192.168.1.20:3000`.

    You see **Lantern needs HTTPS**. That's expected for now. You'll give it a secure address later ([Set up a secure address](https.md)).

17. Choose **Continue anyway**.

    You see **Set up Lantern**, with the steps **Your household**, **Where you are**, **You**, **Your family**, and **Check everything** across the top.

Don't make Lantern reachable from the internet at this address. Its plain address is only for your home network, and for this first setup.

## Common problems

- **`curl` says `The requested URL returned error: 404`.** The address isn't right. Copy the whole command again and run it.
- **Docker says `permission denied while trying to connect to the Docker daemon socket`.** Your user isn't allowed to use Docker yet. Run `sudo usermod -aG docker $USER`, sign out of the server and back in, then run the command again.
- **`docker compose up -d` says `POSTGRES_PASSWORD must be set in .env`.** Step 5 didn't fill in the secret keys. Make sure you're in the `lantern` folder (`cd lantern`), then run step 5 again.
- **Docker says `port is already allocated`.** Something else on the server already uses port 3000. Open `.env` again, set `APP_PUBLISH=3001`, change `:3000` to `:3001` in `APP_BASE_URL`, save, and run step 12 again.
- **Step 14 shows nothing.** Lantern may still be starting. Wait a minute and try again. If Lantern has already been set up, there's no token any more. Sign in instead.
- **The browser can't open the address.** Check you used the server's address from step 6, with `http://` and `:3000`. On the server itself, `curl http://localhost:3000/healthz` should answer with `"status":"ok"`. If it does, a firewall on the server may be blocking port 3000.

**Next:** [Set up your household](set-up.md).
