---
title: "Before you start"
description: "What Lantern Home is, what you need to run it, and the words you'll see along the way."
sidebar:
  order: 1
---

This page helps you decide whether you're ready to install Lantern Home, and explains the words the other pages use. You don't need anything yet to read it.

## What Lantern Home is

Lantern Home is a hub for your family: a shared calendar, chores and rewards, shopping lists and to-dos, a meal plan, and family photos. Everyone sees it on their own phone, tablet, or computer, and on a screen on the wall if you have one.

You run it yourself, on a computer in your home. Your family's plans and photos stay on that computer. There's no account with any company, no subscription, and no ads.

## How it fits together

Lantern runs on **one computer that stays switched on**, called the server. Everyone else opens Lantern in a web browser, on a phone, a tablet, a laptop, or a screen on the wall, and they all see the same thing. Add a dentist appointment on your phone, and it's on the kitchen screen a second later.

## What you need

- **A computer that stays on.** A small home server, a NAS that runs Docker, a mini PC, or an old laptop with its lid open. It needs to run Linux, 64-bit. Lantern itself uses about half a gigabyte of memory, plus disk space for photos.
- **Docker on that computer.** Docker is free software that runs Lantern in its own box. Install it with [Docker's own guide](https://docs.docker.com/engine/install/), including the Compose plugin.
- **A few commands.** You'll copy and paste about a dozen commands into a terminal on the server. Each one is given in full.
- **About 30 minutes** for the install and the first setup.
- **Later, if you like:** a tablet or a screen for the wall, and Tailscale, a free app that lets your family open Lantern safely from anywhere.

To check Docker is ready, open a terminal on the server and type:

```sh
docker compose version
```

You should see a line such as `Docker Compose version v2.40.0`. Any version number is fine.

## Words you'll see

|Word|What it means|
|---|---|
|**Server**|The computer that runs Lantern and keeps the family's data.|
|**Household**|Your family in Lantern: its name, its members, and everything they plan.|
|**Admin**|Someone who can change Lantern's settings. You become the first admin when you set Lantern up.|
|**Member**|Anyone in the household. Each one has a colour, and a role: admin, adult, child, or contributor ([Add your family](family.md)).|
|**Login**|An email and password for signing in. Only members who use Lantern on a device of their own need one.|
|**Display**|A screen the whole family sees, usually on the wall, showing Lantern full screen.|
|**PIN**|A 4 to 6 digit number an adult types on a display to do grown-up things there, such as planning meals.|
|**Setup token**|A one-time code that proves you're the one who installed Lantern. You need it only once, at setup.|
|**HTTPS**|A secure connection to Lantern. Notifications need it, and wall screens need it to stay awake.|

## The path

1. [Install Lantern Home](install.md) on the server.
2. [Set up your household](set-up.md): your family's name, your login, and its members.
3. [Make your first plans](first-plans.md): an event and a shopping list.
4. [Add your family](family.md): logins for the other adults, and PINs.
5. [Set up a secure address](https.md) with Tailscale, so your family can open Lantern at home or away.
6. [Put Lantern on the wall](wall.md).
7. [Use Lantern on your phone or tablet](phone.md), with notifications.

## Common problems

- **`docker compose version` says "command not found" or "unknown command".** Docker, or its Compose plugin, isn't installed yet. Follow [Docker's install guide](https://docs.docker.com/engine/install/) for your system, then try again.
- **I only have a Windows PC or a Mac.** Lantern is made for a Linux computer that stays on. Docker Desktop can run it on Windows or a Mac for a try, but Lantern stops whenever that computer sleeps or switches off.

**Next:** [Install Lantern Home](install.md).
