---
title: "Using a wall display"
description: "What the family's wall display shows, unlocking it with a PIN, night mode, the screensaver, and each display's own settings."
sidebar:
  order: 12
---

The wall display is Lantern on a screen the whole family sees, such as a tablet in the kitchen. It shows the same calendar, chores, meals, and lists as the app, with bigger buttons for touch. This page shows what's on it, how adults unlock it for grown-up things, and how to set each display up the way you want.

**What you need first:** a paired display ([Put Lantern on the wall](../start/wall.md)), and PINs for the adults ([Add your family](../start/family.md#set-a-pin)). To change a display's settings, you need to be an admin.

## What's on the display

![A wall display in landscape: the date and time, a countdown, tonight's dinner, and a chip for each family member across the top, the sections down the side, and Home's cards](./images/display.webp)

- **The sections**, down the side in landscape, or along the bottom in portrait: **Home**, **Calendar**, **Chores**, **Meals**, **Lists**, **To-dos**, and **Photos**. **Rewards** is inside **Chores**.
- **The top**, with the time, the nearest countdown, the weather, tonight's dinner, and a chip for each family member. Choose a person's chip to hide their things from every section. Choose it again to bring them back.
- **The Today panel**, beside every section but Home in landscape: countdowns, today's meals, the to-dos due, and each person's chores.

Everyone can tick off chores, log habits, and ask for rewards. With no connection, the display keeps showing what it last saw, and saves what's ticked off until it's back.

## Unlock it for grown-up things

Some things need an adult or admin, such as planning a meal, changing a chore, or approving a reward. When you choose one, the display asks for a PIN. You can also unlock it first with the padlock at the top.

1. Choose the thing you want to do, or the padlock.

   You see **Who's unlocking?**, with the adults' pictures.

2. Choose your picture.

   You see **PIN for** and your name.

3. Type your PIN, and choose **Unlock**.

   The padlock turns into your picture, and the thing you chose goes ahead.

The display stays unlocked for a few minutes, then locks itself. To lock it sooner, choose your picture at the top. How long it stays unlocked is set by an admin in **Settings → Household**, under **A PIN unlocks a display for**.

## Change a display's settings

1. In the app, in the sidebar, choose **Displays**.
2. Choose **Settings** beside the display.

   You see its settings, such as **Name**, **Orientation**, and **Opens on**.

3. Change what you need (below).
4. Choose **Save**.

   The display changes within a few seconds.

On the display itself, an admin who has unlocked it with their PIN can choose the settings button at the top instead.

|Setting|What it does|
|---|---|
|**Opens on**|The section it shows first, such as **Home** or **Calendar**. **Calendar opens on** chooses the calendar's view, and **Chores opens on** chooses the day or the whole week.|
|**Orientation**|**Follow the screen**, or fixed to **Landscape** or **Portrait** for a screen that reports the wrong way round.|
|**Text size**|**Default**, **Large**, or **Larger**, for reading across a room.|
|**Appearance**|Its theme, or the **Household default**.|
|**Visible members**|Whose events, chips, and columns it shows.|
|**Without a PIN**|What anyone can do there without a PIN: **Add and edit events**, and **Edit lists and their items**. Deleting an event always asks for a grown-up's PIN.|
|**Today panel**|Turn the Today panel on or off.|
|**On-screen keyboard**|Turn it off for a display with a keyboard of its own.|
|**Home**|Turn on **Its own layout** to lay out its own cards for Home, instead of the household's. It starts from the household's layout. You lay it out on a picture of the display's screen, at the size it last reported, with its own **Size**. A display standing in portrait shows its cards in one column, so there you set their order instead. Turn it off to go back to the household's.|
|**No touch**|For a screen nobody touches: no buttons, no keyboard, and no mouse pointer.|
|**Animate screen changes**|Each section fades in as it opens.|

To rename a display, choose **Rename** beside it in **Displays**. To unpair it, choose **Revoke**. It goes back to its pairing code.

## Night mode

Night mode dims the display, or turns it black, overnight.

1. In the display's settings, under **Night mode**, turn on **On a schedule**.
2. Choose the times under **From** and **Until**, such as 21:30 to 6:30.
3. Under **At night**, choose **Dim** or **Black**.
4. Choose **Save**.

A tap wakes the display for a minute. To send it to sleep early, choose **Sleep**. Night mode waits while someone's cooking from a recipe.

## The screensaver

When nobody has touched the display for a while, it shows a slideshow of the family's photos. A tap brings the display back. It doesn't start at night, while someone is typing a PIN, while a dialog is open, or while a recipe or routine is open.

In the display's settings, under **Screensaver**:

- **Show the screensaver:** on or off.
- **Start after:** how many minutes of quiet first.
- **Albums:** which albums it shows, or **All photos**.
- **Order:** **Shuffle**, or **By date**.
- **Slow pan and zoom**, and **Play short videos**.
- **Show the date and time**, **Show the weather**, and **Show the caption and who sent it**, in a corner.
- **Show dashboard cards:** in the other corner, one at a time, the **Cards** you choose: **Today's agenda**, **Tonight's meal**, and **Countdowns and to-dos**.

Photos come from Immich ([Photos](photos.md)).

A display opened at a [secure address](../start/https.md) keeps the photos it shows, and fetches the next few before their turn, so the slideshow carries on while the network is down. It uses up to 1 GB of its own storage for them, and the ones shown longest ago go first. When a photo the screensaver shows is hidden, or taken out of its albums, the display deletes the copy it kept. A display that was off or had no connection does that once it's back. In the **Photos** section, the photos beside the open one are fetched too, so the next one is ready when you swipe.

## Common problems

- **"No adult or admin has a PIN yet."** Set one in the app, in **Settings → Family** ([Add your family](../start/family.md#set-a-pin)).
- **The display keeps asking for a PIN to tick off to-dos or change lists.** Turn on **Edit lists and their items** under **Without a PIN** in its settings.
- **There's no settings button on the display.** It shows only while an admin has unlocked the display. Or use **Displays** in the app.
- **The screen is the wrong way round.** Set **Orientation** to **Landscape** or **Portrait**.
- **The screensaver never starts.** Check **Show the screensaver** is on, and that there are photos. It waits at night, and while a dialog, a recipe, or a routine is open.
- **The display looks out of date after Lantern was updated.** It reloads itself at its next quiet moment. To hurry it, reload the page.

**Next:** [Your own settings](own-settings.md).
