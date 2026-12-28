---
title: "Getting back in"
description: "What to do when someone forgets their password or PIN, including the household's only admin."
sidebar:
  order: 4
---

Lantern doesn't send emails, so there's no "forgot your password" link. Instead, an admin gives a new password from **Settings**, and if the household's only admin is locked out, a command on the server does it. This page covers forgotten passwords, forgotten PINs, and a lost setup token.

**What you need first:** another admin signed in, or a terminal on the server, in the `lantern` folder (`cd ~/lantern`).

## Someone forgot their password

An admin gives them a new one:

1. In the sidebar, under **Settings**, choose **Family**.
2. Choose the person.
3. Under **Login**, choose **Reset login**.
4. Type a new **Password** for them, and choose **Save**.

   They're signed out everywhere.

5. Tell them the new password. They can change it in **More → Password** once they've signed in ([Your own settings](use/own-settings.md)).

## The only admin forgot their password

1. On the server, run this, with the admin's email:

   ```sh
   docker compose exec worker lantern-admin reset-password --email sam@example.com
   ```

   You see `New password for` the email, then the new password. Every session of that login is signed out.

2. Sign in to Lantern with the email and that password, within 24 hours.

   You see **Choose your own password**.

3. Choose a new password, and save it.

   You're signed in, and the password from step 1 no longer works.

## Someone forgot their PIN

An admin sets a new one. In **Settings → Family**, choose the person, then **Set PIN** under **PIN** ([Add your family](start/family.md#set-a-pin)).

If no admin can sign in, set it on the server, with the member's name:

```sh
docker compose exec worker lantern-admin set-pin --member Sam --pin 4821
```

You see that their PIN is now `4821`. Leave out `--pin 4821` for a random one, which it shows.

## Too many wrong PINs

After five wrong PINs, the wall display says "Too many wrong PINs. Try again in 5 minutes." Waiting 5 minutes is enough. To let them try again straight away, run this on the server:

```sh
docker compose exec worker lantern-admin clear-pin-lockout --member Sam
```

You see that they can enter their PIN again.

## The setup token is lost

Before the household is set up, Lantern asks for a setup token. To see it again:

```sh
docker compose exec worker lantern-admin setup-token
```

You see the 64-character token. Once the household is set up, there's no token any more.

To see every command, run `docker compose exec worker lantern-admin help`.

## Common problems

- **`no such service: worker`.** You're not in the `lantern` folder. Run `cd ~/lantern` first.
- **"No login has the email …"** Check the spelling of the email the person signs in with.
- **"No active member is called …"** Check the member's name as it shows in Lantern.
- **The new password from the server stopped working.** It works for 24 hours, and only once, to choose a new one. Run step 1 again.
- **"Setup is complete; there is no setup token any more."** The household is already set up. Sign in instead, or reset the admin's password (above).
- **A member's name has a space in it.** Put it in quotes, such as `--member "Sam Lee"`.

**Next:** [Household settings](use/settings.md).
