<p align="center">
  <a href="https://lanternhome.org"><img src="https://lanternhome.org/brand/kit/lantern-home-tile.svg" width="88" height="88" alt="Lantern Home"></a>
</p>

<h1 align="center">Lantern Home</h1>

<p align="center">
  <strong>The family hub that lives in your home.</strong>
</p>

<p align="center">
  The calendar, chores, lists, meals, and photos the whole household shares:<br>
  on a wall display in the kitchen, on a desktop, and on everyone's phones.<br>
  It runs on your own server, so your family's week stays yours.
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

## Everything the family shares, in one place

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Everyone's week at a glance</h3>
      <p>Each person in their own colour. Subscribe to Google, Apple, and Proton calendars, add holidays, birthdays, countdowns, and the weather, forward invitations to the family's inbox, and share the calendar back to any calendar app.</p>
    </td>
    <td width="50%" valign="top">
      <h3>Chores that get done</h3>
      <p>Rotations that take turns for you, chores several times a day, and routines a child can follow a step at a time. Stars to save toward rewards, habits with streaks, and a weekly recap.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>One list for the shop</h3>
      <p>A grocery list sorted the way your store is walked, with the products you buy remembered. To-dos with due dates and people, checked off by whoever did them.</p>
    </td>
    <td valign="top">
      <h3>Dinner, planned</h3>
      <p>A weekly meal plan and a recipe box. Import recipes from a link or a TikTok caption, cook from a step-by-step view that keeps the screen on, and add the week's ingredients to the list.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Your albums, on the wall</h3>
      <p>The albums you choose from Immich, short videos included, on the dashboard and in the display's screensaver. Grandparents without a login can send photos through a private link.</p>
    </td>
    <td valign="top">
      <h3>A screen the whole family can use</h3>
      <p>Pair any screen from the app, in landscape or portrait, with night mode and an on-screen keyboard. A Debian package turns a mini PC into a display, and a Raspberry Pi image does the same for a Pi.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>And in every pocket</h3>
      <p>Works in any phone's browser and installs to the Home Screen, with notifications for reminders and chores. Changes reach every screen in a second, and Lantern keeps working when the network drops.</p>
    </td>
    <td valign="top">
      <h3>Made for each person</h3>
      <p>A Home screen everyone can arrange for themselves, colour themes and seasonal ones, PINs for the wall, and a contributor login for relatives who only want the photos.</p>
    </td>
  </tr>
</table>

## Private by design

- **Your server, your data.** Everything lives in your household's own PostgreSQL, on a computer you run: a home server, a NAS, or a small PC with Docker. It backs itself up every night, and you can export all of it whenever you like.
- **No account, and reports you can turn off.** There's no account with anyone, us included. Besides the services an admin turns on, Lantern sends only its usage and error reports: none of your data, and only to our own servers. On your own server or on Lantern Full, an admin can turn them off ([what a report carries](docs/guide/usage-reports.md)).
- **AI only if you want it.** Turn school emails, PDFs, and flyer photos into events, list items, and meals, with Anthropic's API or a model you run yourself, such as Ollama. It's off until you choose.

## Works alongside what you already run

Lantern Home is the family's shared screen and app, not another home automation, pantry, or recipe system. It fits beside the tools you have:

|Keep using|And Lantern Home…|
|---|---|
|**Home Assistant**|mirrors its lists into Home Assistant's to-do lists|
|**Grocy**|mirrors the shopping list into Grocy|
|**Mealie** and **Tandoor**|imports your recipe library, and mirrors lists into Mealie|
|**Immich**|shows the albums you choose|
|**Google, Apple, and Proton calendars**|subscribes to them, and shares its own calendar back|
|**Another Lantern Home**|links with it, to share chosen calendars and albums with another household|

## Get started

You need a computer that stays on and runs Docker with its Compose plugin, on amd64 or arm64. Lantern uses about half a gigabyte of memory.

1. **[Before you start](docs/guide/start/before-you-start.md):** what you need, and the words you'll see.
2. **[Install Lantern Home](docs/guide/start/install.md):** two files, four settings, and `docker compose up`.
3. **[Set up your household](docs/guide/start/set-up.md):** its name, your login, and your family.
4. **[Reach it from every phone](docs/guide/start/https.md)** over HTTPS, then **[put it on the wall](docs/guide/start/wall.md).**

The full guides are at **[lanternhome.org/docs](https://lanternhome.org/docs/)**, and in [`docs/guide/`](docs/guide/index.md) here.

## Status

Lantern Home is in daily use, on a family's desktops, phones, and kitchen wall. It's heading for its first release, `v1.0.0`. A native Android app is on its way in its own repository, `lantern-mobile`.

## Developing

Lantern Home is a TypeScript monorepo: Next.js 16 for the app, the display, and the API, a worker for background jobs, Prisma on PostgreSQL 18, and Bun throughout. Everything builds, runs, and tests in Docker:

```sh
docker compose -f docker-compose.local.yml up --watch
```

Then open http://localhost:3000. It needs Docker only, and starts with a demo household whose login the worker prints (`docker compose -f docker-compose.local.yml logs worker`). `scripts/check-in-docker.sh` runs the checks CI runs.

[`CONTRIBUTING.md`](CONTRIBUTING.md) explains how work happens here and the contributor agreement. [`docs/integrations/`](docs/integrations) holds what was verified about each third-party API before using it.

## License

Lantern Home is free software under the [GNU Affero General Public License, version 3](LICENSE): anyone may use, change, and host it, as long as their version stays open source. Contributions come under the contributor agreement in [`CONTRIBUTING.md`](CONTRIBUTING.md), and vulnerabilities are reported as [`SECURITY.md`](SECURITY.md) says.
