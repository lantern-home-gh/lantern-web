// env.test.ts: parsing APP_ENV, KIOSK_MODE, APP_DB_POOL_SIZE, and APP_S3_*: each has a safe default, and anything
// unexpected fails loudly.

import { describe, expect, it } from "vitest";
import { DEFAULT_DB_POOL_SIZE, getAppEnv, getDbPoolSize, getS3Settings, isKioskMode } from "./env";

describe("getAppEnv", () => {
  it("defaults to prod when unset or empty, so development features never turn on by accident", () => {
    expect(getAppEnv(undefined)).toBe("prod");
    expect(getAppEnv("")).toBe("prod");
  });

  it.each(["prod", "dev", "local"] as const)("accepts %s", (value) => {
    expect(getAppEnv(value)).toBe(value);
  });

  it.each(["production", "Local", "test"])("rejects %j", (value) => {
    expect(() => getAppEnv(value)).toThrow(/APP_ENV must be one of prod, dev, local/);
  });
});

describe("isKioskMode", () => {
  it("is on for 1, true, yes, and on, in any case", () => {
    for (const value of ["1", "true", "TRUE", "yes", "On", " on "]) {
      expect(isKioskMode(value)).toBe(true);
    }
  });

  it("is off when unset, empty, or 0, false, no, or off", () => {
    for (const value of [undefined, "", "0", "false", "No", "OFF"]) {
      expect(isKioskMode(value)).toBe(false);
    }
  });

  it("rejects anything else, so a typo can't pick a mode", () => {
    expect(() => isKioskMode("kiosk")).toThrow(/KIOSK_MODE must be/);
  });
});

describe("getDbPoolSize", () => {
  it("is 10 when unset or empty, the size every pool had before the setting", () => {
    expect(DEFAULT_DB_POOL_SIZE).toBe(10);
    expect(getDbPoolSize(undefined)).toBe(10);
    expect(getDbPoolSize("")).toBe(10);
    expect(getDbPoolSize("  ")).toBe(10);
  });

  it("reads a positive whole number, such as a hosted household's small pool", () => {
    expect(getDbPoolSize("2")).toBe(2);
    expect(getDbPoolSize(" 3 ")).toBe(3);
    expect(getDbPoolSize("25")).toBe(25);
  });

  // Each of these would otherwise reach node-postgres as a size it can't use, or read as a different number.
  it.each(["0", "-1", "2.5", "3 connections", "ten", "1e2", "0x10", "99999999999999999999"])(
    "rejects %j",
    (value) => {
      expect(() => getDbPoolSize(value)).toThrow(/APP_DB_POOL_SIZE must be a whole number/);
    },
  );
});

describe("getS3Settings", () => {
  const SET = {
    APP_S3_ENDPOINT: "https://account.r2.example",
    APP_S3_BUCKET: "photos-1",
    APP_S3_ACCESS_KEY_ID: "key-id",
    APP_S3_SECRET_ACCESS_KEY: "a/secret+value=",
  };

  it("PHO-2: has no bucket with none set, whatever the region and prefix say", () => {
    expect(getS3Settings({})).toBeNull();
    expect(
      getS3Settings({ APP_S3_BUCKET: " ", APP_S3_REGION: "auto", APP_S3_PREFIX: "a" }),
    ).toBeNull();
  });

  it("reads all of them, with R2's region and no prefix by default", () => {
    expect(getS3Settings(SET)).toEqual({
      endpoint: "https://account.r2.example",
      bucket: "photos-1",
      accessKeyId: "key-id",
      secretAccessKey: "a/secret+value=",
      region: "auto",
      prefix: "",
    });
    expect(
      getS3Settings({
        ...SET,
        APP_S3_ENDPOINT: " http://192.0.2.7:3900/ ",
        APP_S3_REGION: "garage",
        APP_S3_PREFIX: "/lantern/home/",
      }),
    ).toMatchObject({
      endpoint: "http://192.0.2.7:3900",
      region: "garage",
      prefix: "lantern/home/",
    });
  });

  it("names every variable that's missing, and no value", () => {
    const only = {
      APP_S3_SECRET_ACCESS_KEY: SET.APP_S3_SECRET_ACCESS_KEY,
      APP_S3_BUCKET: "photos-1",
    };
    expect(() => getS3Settings(only)).toThrow(
      "The storage bucket is only partly set up. Set APP_S3_ENDPOINT, APP_S3_ACCESS_KEY_ID too, or none of them.",
    );
  });

  it.each([
    ["APP_S3_ENDPOINT", "account.r2.example"],
    // The address Cloudflare's dashboard shows for a bucket ends with its name.
    ["APP_S3_ENDPOINT", "https://account.r2.example/photos-1"],
    ["APP_S3_ENDPOINT", "https://user:pasted-secret@r2.example"],
    ["APP_S3_ENDPOINT", "https://r2.example:port"],
    ["APP_S3_BUCKET", "Photos 1"],
    ["APP_S3_ACCESS_KEY_ID", "pasted secret"],
    ["APP_S3_ACCESS_KEY_ID", "pasted/secret"],
    ["APP_S3_SECRET_ACCESS_KEY", "pasted\nsecret"],
    ["APP_S3_REGION", "us east"],
    ["APP_S3_PREFIX", "a/../b"],
    ["APP_S3_PREFIX", "a//b"],
    // What's there is removed after 30 days.
    ["APP_S3_PREFIX", "deleted/home"],
  ])("refuses %s as %j without repeating it", (name, value) => {
    const read = () => getS3Settings({ ...SET, [name]: value });
    expect(read).toThrow(name);
    expect(read).not.toThrow(value);
  });
});
