// install.ts: what the installed app is called and looks like in each environment: "Lantern" in teal, "Lantern Dev" in
// tangerine everywhere else, so a dev install is never mistaken for the real one.

import { getAppEnv } from "@app/core";
import { BRAND, LIGHT, MEMBER_PALETTE_LIGHT } from "@app/shared";

export interface InstallIdentity {
  readonly name: string;
  /** The icon's tile, behind the white lantern. */
  readonly color: string;
  /** The lantern's flame on that tile: the brand's lighter amber on teal, a pale yellow on dev's tangerine. */
  readonly flame: string;
  /** The window colour around the app while it starts. */
  readonly background: string;
}

/**
 * The identity for this process's environment.
 *
 * @returns The name and colours.
 */
export function installIdentity(): InstallIdentity {
  const prod = getAppEnv() === "prod";
  return {
    name: prod ? "Lantern" : "Lantern Dev",
    color: prod ? BRAND.light.lantern : MEMBER_PALETTE_LIGHT.tangerine.accent,
    flame: prod ? BRAND.dark.flame : MEMBER_PALETTE_LIGHT.sunflower.fill,
    background: LIGHT.bg,
  };
}
