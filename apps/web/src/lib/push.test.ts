// push.test.ts: where a device stands for notifications, from what its browser offers, Safari on iOS outside the Home
// Screen and a development build without a service worker included.

import { ApiError } from "@app/shared";
import { describe, expect, it } from "vitest";
import {
  NotSubscribedError,
  keepReplaced,
  madeWithKey,
  pushFailureKey,
  pushStateOf,
  readReplaced,
  type PushEnvironment,
} from "./push";

const READY: PushEnvironment = {
  pushApi: true,
  standalone: undefined,
  worker: true,
  permission: "default",
  subscribed: false,
};

describe("pushStateOf", () => {
  it("is off until the browser has a subscription and the permission", () => {
    expect(pushStateOf(READY)).toBe("off");
    expect(pushStateOf({ ...READY, subscribed: true })).toBe("off");
    expect(pushStateOf({ ...READY, permission: "granted" })).toBe("off");
    expect(pushStateOf({ ...READY, permission: "granted", subscribed: true })).toBe("on");
  });

  it("is blocked when the browser said no, subscribed or not", () => {
    expect(pushStateOf({ ...READY, permission: "denied", subscribed: true })).toBe("blocked");
  });

  // Safari on an iPhone has no PushManager in a tab, and says so through navigator.standalone.
  it("asks for the Home Screen on iOS in a Safari tab, and calls other browsers without push unsupported", () => {
    expect(pushStateOf({ ...READY, pushApi: false, standalone: false })).toBe("home-screen");
    expect(pushStateOf({ ...READY, pushApi: false })).toBe("unsupported");
  });

  it("needs a service worker, which development builds don't register", () => {
    expect(pushStateOf({ ...READY, worker: false })).toBe("no-worker");
  });
});

describe("madeWithKey", () => {
  // The household's key as GET /push/key gives it (base64url), and the same bytes as a browser reports them.
  const key = "BAECAwQ";
  const bytes = (...values: number[]) => new Uint8Array(values).buffer;

  it("keeps a subscription made with the household's key", () => {
    expect(madeWithKey(bytes(4, 1, 2, 3, 4), key)).toBe(true);
  });

  // #1938: after a restore the server makes a new pair, and a subscription made with the old one can't be pushed to.
  it("finds one made with a key the server has since replaced", () => {
    expect(madeWithKey(bytes(4, 1, 2, 3, 5), key)).toBe(false);
    expect(madeWithKey(bytes(4, 1, 2, 3), key)).toBe(false);
  });

  it("takes a browser that doesn't say which key it used as current", () => {
    expect(madeWithKey(null, key)).toBe(true);
  });
});

describe("the replaced endpoint kept on the device", () => {
  /**
   * A storage that holds strings in memory, as localStorage does.
   *
   * @returns The storage.
   */
  function memory(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
    const held = new Map<string, string>();
    return {
      getItem: (name) => held.get(name) ?? null,
      setItem: (name, value) => {
        held.set(name, value);
      },
      removeItem: (name) => {
        held.delete(name);
      },
    };
  }

  // #1947: it outlives a subscribe or save that fails, so the next save still names it and the choices come across.
  it("is kept until forgotten", () => {
    const storage = memory();
    expect(readReplaced(storage)).toBeUndefined();
    keepReplaced(storage, "https://fcm.googleapis.com/fcm/send/old");
    expect(readReplaced(storage)).toBe("https://fcm.googleapis.com/fcm/send/old");
    keepReplaced(storage, null);
    expect(readReplaced(storage)).toBeUndefined();
  });

  it("does without storage that's missing or throws", () => {
    const refusing: Pick<Storage, "getItem" | "setItem" | "removeItem"> = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => {
      keepReplaced(refusing, "https://fcm.googleapis.com/fcm/send/old");
    }).not.toThrow();
    expect(readReplaced(refusing)).toBeUndefined();
    expect(readReplaced(undefined)).toBeUndefined();
  });
});

describe("pushFailureKey", () => {
  const refusal = (status: number, code: string) =>
    new ApiError({ type: "about:blank", title: "Problem", status, code });

  // #1950: "can't be turned on" on a device that's on invited Turn off, which loses the device's choices.
  it("tells a device that's on to leave notifications on while the key waits, and one being turned on that it can't", () => {
    expect(pushFailureKey(refusal(409, "keys_unreadable"), true)).toBe("keysUnreadableOn");
    expect(pushFailureKey(refusal(409, "keys_unreadable"), false)).toBe("keysUnreadable");
  });

  // #1950: a test with no subscription here, or one the server treats as not saved, used to say Sent.
  it("asks to open the page again for a test whose subscription isn't saved", () => {
    expect(pushFailureKey(new NotSubscribedError(), true)).toBe("notSaved");
    expect(pushFailureKey(refusal(404, "not_found"), true)).toBe("notSaved");
  });

  it("keeps the limit's words, and says anything else failed", () => {
    expect(pushFailureKey(refusal(422, "rate_limited"), true)).toBe("tooManyTests");
    expect(pushFailureKey(refusal(500, "internal"), true)).toBe("failed");
    expect(pushFailureKey(new Error("offline"), false)).toBe("failed");
  });
});
