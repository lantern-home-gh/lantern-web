---
title: "Your own settings"
description: "Change your password, how Lantern looks on your device, your phone's bottom bar, your picture and buddy, and your notifications, and what happens offline."
sidebar:
  order: 13
---

Each person with a login has a few settings of their own: their password, how Lantern looks on each of their devices, the tabs at the bottom of their phone's screen, a photo or a buddy to show instead of their initial, and their notifications. They're all in **More**, and changing them affects nobody else.

**What you need first:** a login ([Add your family](../start/family.md#give-someone-a-login)), and you signed in.

## Open More

1. At the bottom of the sidebar, choose your name. On a phone, open the sidebar first with the menu button at the top left.

   A menu opens, with **Theme**, **More**, and **Sign out**.

2. Choose **More**.

   You see **More**: **Appearance**, **Your picture**, **Your buddy**, **Notifications**, **Password**, **Phones**, **What's new**, and **Report a bug**. Admins also see **Settings**, for the household's. Someone who only sees Photos has no **Notifications** here. On a phone there's **Bottom bar** too.

   ![The More page: your name and role, then Appearance with its themes and editor themes, and Your buddy](./images/own-settings.webp)

## Change your password

1. In **More**, choose **Password**.
2. Type your **Current password**.
3. Type a new one into **New password**, of at least 8 characters, and again into **New password again**.
4. Choose **Change password**.

   You see "Password changed. Your other browsers are signed out." This browser stays signed in. On other devices, sign in again with the new password.

If you've forgotten your password, ask an admin to give you a new one ([Add your family](../start/family.md)).

## Choose how Lantern looks

**Appearance** sets how Lantern looks on this device only, such as your phone, without changing anyone else's.

1. In **More**, under **Appearance**, choose a look: **Auto** follows the household's choice, or your device's light or dark setting. The others are light, dark, and colour themes, such as **Nora Borealis**, which is pink all over, buttons too. Under **Editor themes** are dark themes after code editors' colours, such as **Solarized Dark** and **Midnight**. They aren't checked for contrast, so some text may be hard to read.

   Lantern changes at once.

2. To stop each screen fading in as it opens, turn off **Animate screen changes**.

**Theme** in the menu under your name does the same without opening **More**. It opens the same choices, each shown in its own colours. Tap one to try it, and close the sheet when you're happy.

## Choose the tabs at the bottom of your phone

On a phone, the bar at the bottom of the screen has four tabs, **Home**, **Calendar**, **Chores**, and **Lists**, then **More**. You can put other screens there, such as **Meals** or **To-dos**, on this phone only.

1. In **More**, choose **Bottom bar**.
2. Under **Tab 1** to **Tab 4**, choose a screen for each place, from the left.

   The bar changes at once. Choosing a screen that's already in the bar swaps the two.

3. To go back to the usual four, choose **Use the usual tabs**.

**More** always comes last, and it opens every other screen.

## Add your picture

A photo of you shows instead of your buddy, emoji, or initial, wherever your picture appears.

1. In **More**, under **Your picture**, choose **Upload a photo**, and pick one from your device. Where the household has photos from Immich, **Choose from Photos** picks one of those instead.

   Your picture changes everywhere within a few seconds. It doesn't show in Photos.

2. To go back to your buddy or initial, choose **Remove**.

A picture you chose from Photos lasts as long as the photo is in Immich. If someone deletes the photo there, or Immich is disconnected, your buddy, emoji, or initial shows again. A photo you upload stays until you change it.

If Lantern says it can't read the file, choose a JPEG, PNG, or WebP photo. Photos larger than 15 MB aren't taken.

## Choose your buddy

A buddy is a friendly drawing that shows instead of your initial or emoji, wherever your picture appears, such as on chores and the wall display. While you have a photo, the photo shows instead.

1. In **More**, under **Your buddy**, choose one.

   Your picture changes everywhere within a few seconds.

An admin can also choose a member's buddy, or upload a photo for them, in **Settings → Family**.

## Notifications

Reminders for events and chores, and reward requests for adults, are turned on separately on each device ([Use Lantern on your phone or tablet](../start/phone.md#turn-on-notifications)).

## What's new

After Lantern is updated, the first time you open it on each device, a short **What's new** note says what changed. Choose **Close** when you've read it. It doesn't show again on that device. To read it again, choose **What's new** in **More**. It lists every update, the newest first.

## Getting started

**Getting started** shows the welcome again, then Home's first steps, for anyone who skipped or hid them, or wants another look. Someone who only sees Photos has **Welcome** here instead.

## Report a bug

**Report a bug** opens Lantern Home's feedback form in a new tab (in the phone app, in your phone's browser), already filled in with the version of Lantern you're running. Say what went wrong, or what you'd like. An email address for a reply is up to you. Lantern sends nothing about your household, only the version and that you came from the app. If your household's admin has turned it off, **More** doesn't show it.

## Phones

**Phones** lists the phones where the Lantern app is signed in as you, with when each was last used. Choose **Sign out** beside one you've lost or given away, then **Sign out** again. It stops showing your household at once.

Inside the app, **Lock Lantern on this phone** asks for your fingerprint, face, or screen lock each time it opens.

## When there's no connection

Lantern keeps what you've opened lately on your device, with the lists, this week's and next week's meals, and today's chores. With no connection, it shows them as they were, and saves what you tick off or add.

- A badge at the top says **Offline**, and how many changes are waiting, such as **Offline · 2 waiting**.
- When the connection comes back, Lantern sends the changes in the order you made them, and the badge goes.
- If someone changed the same thing elsewhere in the meantime, Lantern shows theirs, and tells you yours couldn't be saved.

Signing out with changes still waiting asks first, since signing out throws them away.

## Common problems

- **"That's one of the most common passwords. Choose another."** Choose a less common password.
- **"That isn't your current password."** Check for capitals, and try again.
- **"Too many tries. Wait 10 seconds, then try again."** After three tries in a row, Lantern waits 10 seconds before taking another. If your household is hosted by Lantern Home, it says 15 minutes instead, after five tries.
- **"The two new passwords aren't the same."** Type the new password again, the same both times.
- **There's no More in the menu.** Lantern on this device hasn't updated yet. Reload the page.
- **Changes made offline didn't appear.** Check the badge. They're still waiting for a connection. If it says **Sign in to send**, sign in again, as the same person, to send them.

**Next:** [Upgrading Lantern](../install.md).
