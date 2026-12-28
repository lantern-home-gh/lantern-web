// global.d.ts: tells next-intl the shape of the messages, so `t("display.title")` is type-checked against en.json.

import type en from "../../messages/en.json";

declare module "next-intl" {
  interface AppConfig {
    Messages: typeof en;
  }
}
