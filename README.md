<p align="center">
  <a href="https://lanternhome.org"><img src="https://lanternhome.org/brand/kit/lantern-home-tile.svg" width="88" height="88" alt="Lantern Home"></a>
</p>

<h1 align="center">Lantern Home</h1>

<p align="center">
  A calendar, chore list, grocery list, and meal planner for a household, running on your own server.<br>
  You use it on a wall display, a computer, a tablet, or a phone.
</p>

<p align="center">
  <a href="https://lanternhome.org"><strong>Website</strong></a>
  &nbsp;·&nbsp;
  <a href="https://lanternhome.org/docs/"><strong>Docs</strong></a>
  &nbsp;·&nbsp;
  <a href="docs/guide/start/before-you-start.md"><strong>Get started</strong></a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md"><strong>Contribute</strong></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://lanternhome.org/press/screens/display-home-landscape-dark.webp">
    <img src="https://lanternhome.org/press/screens/display-home-landscape-light.webp" width="880" alt="Lantern Home's Home screen on a wall display, in landscape">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://lanternhome.org/press/screens/app-calendar-desktop-dark.webp">
    <img src="https://lanternhome.org/press/screens/app-calendar-desktop-light.webp" width="660" alt="The week's calendar in the desktop app, each person's events in their own colour">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://lanternhome.org/press/screens/app-home-phone-dark.webp">
    <img src="https://lanternhome.org/press/screens/app-home-phone-light.webp" width="190" alt="Lantern Home's Home screen on a phone">
  </picture>
</p>

## What it does

- The calendar shows everyone's events, with a colour for each person. It can subscribe to your Google, Apple, and Proton calendars, and other calendar apps can subscribe to Lantern's.
- Chores can take turns between people, and children can follow a routine one step at a time. Finished chores earn stars, which pay for rewards you set up.
- The grocery list is sorted in the order you walk your store. To-dos have due dates and the people they're for.
- You can plan the week's meals, keep your recipes, import new ones from a link, and add what a week needs to the grocery list.
- Adults can each keep a monthly budget and split what they pay for.
- Photos come from the Immich albums you choose, and a wall display shows them when nobody is using it.
- Any screen with a browser can be a wall display. The [guides](docs/guide/displays.md) cover tablets, mini PCs, and the Raspberry Pi.

If the network drops, Lantern keeps showing what it last had, and most changes you make are sent once it's back.

## Your data

What your household enters is stored on your server. Lantern backs up its database there every night, and an admin can export everything at any time.

You don't need an account with us. Lantern contacts other services only when someone in your household turns them on or agrees to it. That includes the [usage and error reports](docs/guide/usage-reports.md), which never contain your household's data. On your own server, none are sent until an admin says yes.

AI is off until an admin sets it up, with Anthropic's API or a model you run yourself, such as Ollama. It can turn emails, PDFs, and photos of flyers into events, list items, and meals.

## Works with

|Service|What Lantern does|
|---|---|
|Home Assistant|Copies its lists into Home Assistant's to-do lists|
|Grocy|Copies the grocery list into Grocy|
|Mealie|Imports your recipes, and copies lists into Mealie|
|Tandoor|Imports your recipes|
|Immich|Shows the albums you choose|
|Google, Apple, and Proton calendars|Shows their events, which you still change in their own apps|
|Another household's Lantern|Shares the calendars and albums each of you chooses|

## Install it

You need a computer that stays on and runs Docker with its Compose plugin, on amd64 or arm64. Lantern uses about half a gigabyte of memory.

1. Read [Before you start](docs/guide/start/before-you-start.md).
2. [Install Lantern Home](docs/guide/start/install.md).
3. [Set up your household](docs/guide/start/set-up.md).
4. [Set up a secure address](docs/guide/start/https.md), for notifications and for using it away from home.
5. [Put it on the wall](docs/guide/start/wall.md), if you want a wall display.

All the guides are at [lanternhome.org/docs](https://lanternhome.org/docs/) and in [`docs/guide/`](docs/guide/index.md).

## Status

Lantern Home is in beta, and one family uses it every day. The first full release will be 1.0.0. A native phone app is in the works.

## Developing

Lantern Home is a TypeScript monorepo that runs on Bun. The app, the display, and the API are Next.js 16, a worker runs the background jobs, and the data is in PostgreSQL 18 through Prisma. It builds, runs, and tests in Docker, which is all you need to start it:

```sh
docker compose -f docker-compose.local.yml up --watch
```

Then open http://localhost:3000. It starts with a demo household, and the worker prints its login (`docker compose -f docker-compose.local.yml logs worker`). `scripts/check-in-docker.sh` runs the same checks as CI.

[`CONTRIBUTING.md`](CONTRIBUTING.md) explains how to contribute and has the contributor agreement. [`docs/integrations/`](docs/integrations) has notes on each outside API that Lantern uses.

## License

Lantern Home is free software under the [GNU Affero General Public License, version 3](LICENSE). Anyone may use, change, and host it, as long as their version stays open source. To report a vulnerability, follow [`SECURITY.md`](SECURITY.md).
