# Inbox fixtures

Hand-made messages for the inbox's tests (`process.int.test.ts` and `invites.int.test.ts`), with CRLF line endings as mail travels (RFC 5322). `.gitattributes` keeps their bytes as they are.

|File|What it is|
|---|---|
|`from-member.eml`|Plain text from Sam, a member whose login is `sam@example.com`, with the address in mixed case|
|`from-stranger.eml`|From a sender on no allowlist, with a calendar part that must never be read|
|`forged-member.eml`|Claims to be from Sam's login, with a `text/calendar` part that must never be read: the mailbox provider's Authentication-Results, on top, says DMARC failed, and a second one below it, written by the forger, says everything passed|
|`verified-member.eml`|Plain text from Sam's login, whose provider's Authentication-Results says DKIM, SPF, and DMARC passed|
|`with-invite.eml`|From an extra allowed sender, `school@example.org`: text and a `text/calendar` REQUEST in a `multipart/alternative`, inside a `multipart/mixed`|
|`no-message-id.eml`|From an allowed sender, without a Message-ID or a Date|
|`google-request.eml`, `google-update.eml`, `google-cancel.eml`|An invite as Google Calendar sends one, modelled on its messages: the organizer as From and Google as Sender, `multipart/mixed` around text, HTML, and a 7-bit `text/calendar` part, with the same object again as a base64 `invite.ics` attachment; times in `Europe/London`. The request is SEQUENCE 0 at 10:00, the update SEQUENCE 1 at 14:00, the cancel SEQUENCE 2|
|`outlook-request.eml`, `outlook-update.eml`, `outlook-cancel.eml`|An invite as Exchange and Outlook send one, modelled on their messages: `multipart/alternative` with a base64 `text/calendar` part, times in the Windows zone `GMT Standard Time` defined by its own VTIMEZONE, a long hex UID, and `X-MICROSOFT-CDO-*` properties and a VALARM. The request is SEQUENCE 0 on 12 November, the update SEQUENCE 1 on the 13th, the cancel SEQUENCE 2|
|`outlook-series.eml`, `outlook-exception.eml`|The same shape for a series: the request is a weekly series on Thursdays at 16:00 from 5 November, six times, SEQUENCE 0 (`X-MICROSOFT-CDO-INSTTYPE:1`); the update is the exception Outlook sends alone when one occurrence moves, with no master: `RECURRENCE-ID` 19 November at 16:00, now 17:00 to 18:00, SEQUENCE 1 (`INSTTYPE:3`)|
|`outlook-occurrence.eml`, `outlook-occurrence-cancel.eml`|An invite to one occurrence of a series the household isn't invited to, as Outlook sends it: a lone `VEVENT` with a `RECURRENCE-ID` equal to its start, 26 November at 18:00, SEQUENCE 0; then its CANCEL, `STATUS:CANCELLED`, SEQUENCE 1|

They're hand-made from the structure of real invites, not copies of real messages, so no one's address or event is in them.
