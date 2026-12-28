---
title: "Mirroring a list into another app"
description: "Copy a Lantern list into a list in Home Assistant, Grocy, or Mealie, kept up to date by itself."
sidebar:
  order: 18
---

If your home already uses Home Assistant, Grocy, or Mealie, Lantern can copy a list into a list there and keep it up to date, so the shopping list shows on your Home Assistant dashboard or in Grocy too. The copy goes one way: you change the list in Lantern, and Lantern changes the other app's list to match.

**What you need first:**
- Home Assistant, Grocy, or Mealie running, with a list in it to copy into;
- an access token from that app (below);
- you signed in to Lantern as an admin.

**The other app's list is replaced.** Lantern's list wins. Anything added, renamed, ticked, or removed in the other app is put back the way Lantern has it at the next sync. Choose an empty list there, or one you don't mind losing.

## Get a token from the other app

- **Home Assistant:** open your profile, then **Security**, and under **Long-lived access tokens** create one. Copy it.
- **Grocy:** open the user menu, choose **Manage API keys**, and add one. Copy it.
- **Mealie:** open your profile, then **API Tokens**, and make one. Copy it.

## Set up the mirror

1. In Lantern's sidebar, under **Settings**, choose **Integrations**.
2. Under **List sync**, find **Add a sync**.
3. Under **Service**, choose **Home Assistant**, **Grocy**, or **Mealie**.
4. Type the app's address into **Address**, such as `http://homeassistant.local:8123`.
5. Paste the token into **Token**.
6. Choose **Test**.

   Lantern signs in to the app, and lists its lists under **List in** and the app's name.

7. Choose the list to copy into.
8. Under **Lantern list**, choose the Lantern list to copy, such as **Grocery**.
9. Choose **Add sync**.

   The sync shows under **List sync**, such as "Grocery → Shopping List in Home Assistant", and Lantern copies the list straight away.

On Lantern's **Lists** screen, admins see where each list is mirrored.

## Keep it up to date

Lantern copies the list whenever it changes, and every 15 minutes besides. To copy it now, choose **Sync now** beside the sync. Each sync shows when it last ran, or what went wrong.

## Stop mirroring

1. Choose **Remove** beside the sync, then confirm.

   Lantern stops copying. The other app's list keeps what it has.

## Common problems

- **"That service has no lists to mirror into. Make one there, then test again."** Make a list in the other app first. In Home Assistant, that's a to-do list, such as the Shopping List.
- **"The service refused the token. Make a new one and enter it."** Make a new token in the other app, and paste it whole.
- **"Lantern can't reach that address."** Check the **Address** opens the app in a browser, and that the app is running. Use the computer's name or address, not `localhost`: to Lantern, that means Lantern itself.
- **"The service answered something Lantern can't read."** The **Address** is another app's, or a page inside the app. Use the address of the app's home page.
- **Items I added in the other app disappeared.** Lantern's list wins, so the other app's list is put back to match it. Add them in Lantern instead.
- **"Another sync already mirrors into that list."** Each list in the other app takes only one Lantern list. Choose another, or remove the old sync first.
- **"The service doesn't have that list any more."** The list was deleted in the other app. Remove the sync, and add it again with another list.
- **A sync starts with "A deleted list".** Its list was deleted in Lantern, so the sync has stopped. Remove it, and add a sync for another list if you like.

**Next:** [Upgrading Lantern](../install.md).
