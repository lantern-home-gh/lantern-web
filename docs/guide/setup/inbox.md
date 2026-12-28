---
title: "Setting up the household's inbox"
description: "Give Lantern a mailbox, so invites sent or forwarded to it land on the calendar by themselves."
sidebar:
  order: 15
---

Lantern can read a mailbox of the household's own. Send or forward an invite to it, such as a party invitation or a dentist's appointment, and the event appears on Lantern's calendar. Lantern only reads. It never sends, replies, or moves mail.

**What you need first:**
- **A mailbox just for the household,** such as a new Gmail address. A personal one works, but Lantern then reads all its new mail.
- **An app password for it:** a password the email provider makes for one app, which you can revoke without changing the account's own. The steps for each provider are below.
- You signed in to Lantern as an admin.

## Providers that work

|Provider|IMAP server|Security|User name|
|---|---|---|---|
|Gmail|`imap.gmail.com`|TLS|The full address|
|iCloud Mail|`imap.mail.me.com`|TLS|The part before the @, or else the full address|
|Fastmail|`imap.fastmail.com`|TLS|The full address|

**Gmail:** app passwords need 2-Step Verification on the Google Account. Make one at **Google Account → Security → App passwords** ([Google's help](https://support.google.com/mail/answer/185833)). A work or school account, or one with Advanced Protection, may not offer them.

**iCloud Mail:** app-specific passwords need two-factor authentication on the Apple Account. Make one at [account.apple.com](https://account.apple.com), under **Sign-In and Security → App-Specific Passwords** ([Apple's help](https://support.apple.com/en-us/102654)).

**Fastmail:** make an app password in Fastmail's settings. The account's own password won't work ([Fastmail's help](https://www.fastmail.help/hc/en-us/articles/1500000278342-Server-names-and-ports)).

**Any other provider** that offers IMAP with app passwords works too. Use the server and security its help pages give for IMAP. For a mail server on your own network, **Security** also offers **STARTTLS** and **None**. With **None**, the password travels unencrypted.

**These don't work:**
- **Outlook.com, Hotmail, and Microsoft 365** sign other apps in only through Microsoft's own sign-in page, which Lantern doesn't support. An Outlook.com address can still forward invites to a mailbox that works.
- **Proton Mail** reaches other apps only through Proton Mail Bridge, a desktop app, not a server Lantern can sign in to.

## Connect the mailbox

1. In the sidebar, under **Settings**, choose **Inbox**.

   You see **Inbox**, with the **Mailbox** form.

2. Type the provider's server into **IMAP server**, such as `imap.gmail.com`.
3. Under **Security**, leave **TLS (usually port 993)**. The **Port** fills itself in.
4. Type the mailbox's address into **User name**.
5. Paste the app password into **App password**.
6. Leave **Folder** as **INBOX**, unless a filter puts the household's mail in another folder.
7. Under **Other allowed senders**, type any address whose invites should come through besides the family's, one per line, such as a school's or a grandparent's.
8. Choose **Test and save**.

   Lantern signs in to the mailbox to test it, then says "Connected. Lantern checks it shortly." Soon after, you see **Last checked** and when.

Lantern starts with the newest message, so mail already in the mailbox isn't read. The app password is stored encrypted and never shown again. To change the folder or the senders later, leave **App password** blank.

## Who can send to it

Lantern reads mail only from the sign-in addresses of the family's members, and the **Other allowed senders** you added. Anything else is listed as **Ignored**, with "Not an allowed sender.", and nothing more of it is read.

Anyone can write someone else's address in a message's From line, so Lantern also checks what your mail provider found when the message arrived: whether the sender's own mail service vouched for it (DMARC, DKIM, or SPF). A message that claims to be from an allowed address but wasn't vouched for is listed as **Ignored**, saying it may be forged, and nothing more of it is read. Gmail, iCloud Mail, and Fastmail all do these checks. A mail server of your own that doesn't do them leaves Lantern only the From line to go on, so a stranger who knows the household's address and a member's address could add events to the **Invited** calendar, or send text to **Import with AI**, where an adult still reviews it.

**Forwarding from your own address:** add a forwarding rule there, sending invites to the household's mailbox. If a forwarded message still names the original sender in its From line, add that sender to **Other allowed senders** too.

## What happens to an invite

- **An invite** adds its event to the **Invited** calendar, which the first invite makes. In **Settings → Calendars**, you can rename it, recolour it, hide it, or set who its events are for.
- **An update from the organiser** changes the event, and **a cancellation** removes it, or one date of a repeating event.
- **Invited events can't be changed in Lantern:** only the organiser changes them.
- **Lantern never answers invites.** Accept or decline them where they arrived.
- **A message with no invite,** while AI is set up, goes to **Import with AI** for an adult to review. The AI reads it for events, list items, and meals ([Setting up AI](ai.md)). Without AI, it's only listed.

## See what Lantern did

Under **Messages**, on the **Inbox** page, every message Lantern read is listed, newest first, with who sent it, when, and what happened: **Invite**, with what it did to the calendar; **Read, nothing to do**; **Sent to AI import**; or **Ignored**, with why.

To stop Lantern reading the mailbox, choose **Disconnect**, then confirm. Events it already added stay.

## Common problems

- **"The mail server refused the user name or password. Some providers need an app password."** Make an app password and paste that, not the account's own password. For iCloud Mail, try the part of the address before the @ as the **User name**.
- **"Lantern can't reach the mail server. Check its name and port."** Check the **IMAP server** is spelled right, and the computer Lantern runs on can reach the internet.
- **"The mail server's secure connection failed. Check the security and the port."** Choose **TLS** and port 993, unless your provider says otherwise.
- **"That folder isn't in the mailbox."** Check the **Folder**'s spelling, or set it back to **INBOX**.
- **An invite didn't arrive.** Check **Messages**. If it says **Ignored** and "Not an allowed sender.", add the sender to **Other allowed senders**. If it says the message may be forged, the sender's mail service didn't vouch for it. Ask them to send it again from their usual address, or to ask whoever runs their mail to set up DKIM or DMARC. Mail already in the mailbox before you connected isn't read.

**Next:** [Setting up AI](ai.md).
