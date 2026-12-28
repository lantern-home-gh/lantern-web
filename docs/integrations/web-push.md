# Web Push

Web Push carries Lantern's notifications (APP-4): reward requests and decisions, event reminders (CAL-11), and chore reminders at their due times. A member turns them on per device; until someone does, Lantern sends nothing. The payload passes through the browser vendor's push service (Google's for Chrome, Mozilla's for Firefox, Apple's for Safari), encrypted so that service can't read it, and kept minimal (SPEC Section 9).

Verified on 2026-10-23 against RFC 8030, RFC 8291, and RFC 8292 at rfc-editor.org, and WebKit's "Web Push for Web Apps on iOS and iPadOS" (webkit.org/blog/13878).

## How a push travels

1. **Subscribing.** The browser's `PushManager.subscribe({ userVisibleOnly: true, applicationServerKey })` takes the household's VAPID public key. It answers with a subscription:
   - an `endpoint` URL on the vendor's push service;
   - two keys, `p256dh` (the browser's P-256 ECDH public key, 65 octets uncompressed) and `auth` (a 16-octet secret), both base64url.
   - Lantern stores it for the signed-in user (#724).
2. **Sending** (RFC 8030 Section 5) is one `POST` to the endpoint:
   - `Content-Encoding: aes128gcm`, and `Content-Type: application/octet-stream`;
   - `TTL`: the seconds the push service may hold the message for an offline device;
   - optionally `Urgency` (`very-low`, `low`, `normal`, `high`) and `Topic` (a later message with the same topic replaces one not yet delivered);
   - `Authorization: vapid t=<jwt>, k=<public key>`.
3. **Delivery.** The service worker's `push` event gets the decrypted payload and must show a notification (`userVisibleOnly`).

## Encryption (RFC 8291, `packages/core/src/push/encrypt.ts`)

Each push uses a new P-256 key pair and a new 16-octet salt:

- `ecdh_secret` = ECDH(the one-time private key, `p256dh`);
- `PRK_key` = HMAC-SHA-256(`auth`, `ecdh_secret`);
- `IKM` = HMAC-SHA-256(`PRK_key`, "WebPush: info" ‖ 0x00 ‖ `p256dh` ‖ the one-time public key ‖ 0x01);
- then RFC 8188's `aes128gcm`:
  - `PRK` = HMAC-SHA-256(salt, `IKM`);
  - the content key is the first 16 octets of HMAC-SHA-256(`PRK`, "Content-Encoding: aes128gcm" ‖ 0x00 ‖ 0x01);
  - the nonce is the first 12 octets of HMAC-SHA-256(`PRK`, "Content-Encoding: nonce" ‖ 0x00 ‖ 0x01).

The body is an 86-octet header, then one AES-128-GCM record:

- the header is the salt (16), the record size 4096 (4), the key id's length 65 (1), and the one-time public key as the key id (65);
- the record is the payload, then the last-record delimiter 0x02, encrypted, with its 16-octet tag.

Push services accept a body of 4096 octets (RFC 8030 Section 7.2), so a payload is at most 3993 octets (`MAX_PAYLOAD_BYTES`). Lantern's are far smaller: a kind, a few words, and a path.

The unit tests reproduce RFC 8291 Appendix A's body byte for byte.

## VAPID (RFC 8292, `packages/core/src/push/vapid.ts`)

- **One P-256 key pair per household,** made on first start. The public key is the browser's `applicationServerKey`; the private key is kept encrypted with `crypto.ts`. Subscriptions are bound to the public key, so a new pair orphans every one of them. When its private half can't be decrypted under the current `APP_SECRET_KEY`, after a restore under another key, nothing is sent until an admin puts the old key back or resets the pair in the app. A reset marks every subscription, which gets nothing more. Each browser subscribes again, naming the old one, and its new subscription takes the old one's choices of what to send (`docs/decisions/1942-keys-reset-by-admin.md`).
- **The token** is a JWT signed with ES256. WebCrypto's ECDSA signature is already the 64-octet r ‖ s that JWS wants.
  - `aud` is the endpoint's origin.
  - `exp` is 12 hours ahead (RFC 8292 allows at most 24 from the request, and half leaves room for clock skew).
  - `sub` is a contact: `mailto:` or `https:`. Lantern uses `APP_BASE_URL`.
- **`k`** is the public key, uncompressed, base64url.

## Push services' answers

|Status|Meaning|Lantern|
|---|---|---|
|201|Accepted for delivery|done|
|400|Malformed request, such as a bad header|logged; not retried|
|401, 403|VAPID missing or invalid, or the subscription was made with another key|logged; not retried|
|404, 410|The subscription is gone: the browser unsubscribed, or the permission was revoked|the subscription is removed|
|413|The body is too large|logged; not retried (payloads are far below the limit)|
|429|Too many requests; may carry `Retry-After`|retried later|
|5xx|The push service failed|retried later|

## No library

WebCrypto in Bun does every step. The common Node library, `web-push`, sends the request with its own HTTP client. That would bypass `createGuardedFetch`, which every address a browser or a user chose must go through (`docs/decisions/112-ssrf-guard.md`). So Lantern only encrypts and signs here, and #724 sends through the guarded fetch.

## iPhone and iPad

- **iOS and iPadOS 16.4 and later** deliver web push, but **only to a web app added to the Home Screen**: Safari's Share → Add to Home Screen. In a Safari tab, `PushManager` isn't there.
- The manifest's `display` must be `standalone` or `fullscreen`; Lantern's app manifest is `standalone`.
- **Permission must be asked from a direct action,** such as pressing Turn on.
- Apple's push service is standard Web Push with VAPID. A server that limits where it connects allows `*.push.apple.com`.
