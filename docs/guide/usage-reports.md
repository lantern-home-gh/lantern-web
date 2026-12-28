---
title: "Usage and error reports"
description: "What Lantern's usage and error reports carry and never carry, where they go, how long they're kept, and how an admin turns them off."
sidebar:
  order: 7
---

Lantern can send Lantern Home short reports of which screens and features your household uses, and the errors it runs into, so the parts people rely on get better and the bugs get fixed. This page says exactly what a report holds, what it never holds, where it goes, and how to turn reports off.

You don't need to do anything to read this page. To change the setting, you need to be one of the household's admins.

## The short version

- Reports never carry your household's own things: no names, no email addresses, no events, lists, notes, amounts, photos, or messages, and nothing anyone typed.
- They go only to Lantern Home's own servers, never to another company.
- On your own server, or on Lantern Full, an admin chooses whether to send them, and nothing is sent until an admin has answered. On Lantern Free they're always on.

## What a report carries

Each report is one of three things:

- **A screen opened**, named by its pattern, such as `/app/lists/:id`. Every id, date, and search in the address is replaced by `:id` or left out, so the report says which screen, never which list.
- **A feature used**, from a fixed list, such as a chore checked off, an item added to a list (and whether it was typed or spoken), a recipe imported, or a meal planned. Each one carries only counts, durations, and choices from a fixed set, such as "from the Home screen" or "two days of leftovers". There's nowhere in it for text.
- **An error**, from a browser, the phone app, or the server, or a photo that won't load, with the reason in a word (such as refused or missing): its name, its message with anything that could be your data taken out (quoted text, numbers, ids, and email addresses become placeholders, and anything past 200 characters is cut), and where in Lantern's code it happened (file, function, line). A screen's or a background task's name says where it happened, never your web address.

Every report also says:

- the version of Lantern, and whether it's self-hosted, Lantern Free, or Lantern Full;
- whether it came from the app in a browser, a wall display, or the phone app;
- the browser's and the operating system's family, such as Safari on iOS, never their versions or the device;
- your household's language and region, such as `en-GB`;
- a random id for your household, made for reports and nothing else;
- for a person, an id made from their login with your server's own secret key, so Lantern Home can count people without knowing who they are, and can't match them to anyone on another server. A wall display gets an id the same way.

## What a report never carries

- Names, email addresses, or passwords.
- Your IP address, or a family member's. Your server sends the reports, so Lantern Home sees only your server's address.
- Your household's address, location, or time zone.
- Anything from your household's records: events, chores, lists, notes, amounts, recipes, photos, messages, or their ids.

## Where reports go

Your browser, the wall display, and the phone app never send reports anywhere but your own Lantern server. Your server checks each one against the fixed list of what a report may hold, keeps it for a few minutes, and then sends it on:

- usage to **Umami**, and errors to **GlitchTip**, both open source and run by Lantern Home on its own servers at `reports.lanternhome.app`;
- never to a third party, and never to an advertising or analytics company.

## How long reports are kept

- **On your server:** at most 7 days, and never more than 10,000 reports, while it waits to send them. If Lantern Home can't be reached, it tries again later, waiting longer each time, up to 6 hours. A browser holds at most 100 reports while it's offline.
- **At Lantern Home:** usage for 13 months, so a year's seasons can be compared, and errors for 90 days.

Nothing joins a report to an account. Your household's random id lives only in your Lantern and in Lantern Home's report servers.

## Who can turn reports off

- **Your own server, or Lantern Full:** an admin. Nothing is sent until an admin has said yes.
- **Lantern Free:** reports are always on, and Settings says so. They can be turned off with Lantern Full.

## Turn reports on or off

An admin answers in one of three places:

- **During setup:** the **Usage and error reports** step, on to start with. It says what's sent, with a link to the privacy policy.
- **Afterwards:** **Settings → Household → Usage and error reports**. Switch **Send usage and error reports** on or off. It's saved straight away.
- **A household set up before reports existed:** the first time an admin opens Lantern, a box at the top asks **Send usage and error reports?** Choose **Send reports** or **Don't send**. Until someone answers, nothing is sent.

Turning reports off also throws away the reports still waiting on your server, so none leaves after you've said no.

### Where reports go from your own server

The address reports go to is `APP_TELEMETRY_URL` in your `.env` file, with `APP_TELEMETRY_SITE` and `APP_TELEMETRY_DSN` beside it ([Install Lantern Home](start/install.md) shows where `.env` is). In this version all three are empty unless you set them. While `APP_TELEMETRY_URL` is empty, Lantern sends nothing at all, and neither the setup step nor the setting in Settings shows.

## The privacy policy

Lantern Home's privacy policy says the same in its own words: [Usage and error reports](https://lanternhome.org/privacy/#usage-and-error-reports).

## Common problems

- **I don't see the setting in Settings → Household.** Either you're not an admin, or your server has no `APP_TELEMETRY_URL`, so it sends nothing and there's nothing to choose.
- **I turned reports off, but the switch is back on.** On Lantern Free they can't be turned off. The page says so in place of the switch.
- **The box asking about reports keeps showing.** It stays until an admin answers. Choose **Send reports** or **Don't send**.

Next: [household settings](use/settings.md), for the rest of what an admin can change.
