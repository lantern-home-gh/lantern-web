// scripts/pi-image-list.ts: writes the Raspberry Pi Imager repository file for the display image, so Imager lists
// "Lantern display" and offers its OS customisation (Wi-Fi, hostname, user, SSH) through cloud-init.

// Run by scripts/build-pi-image.sh; the fields follow Imager's os_list schema (docs/guide/displays.md).

import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** What the build measured about one image. */
export interface PiImage {
  /** Where Imager downloads the `.img.xz` from. */
  readonly url: string;
  /** Where Imager shows its icon from: the release's copy of a Lantern instance's own icon. */
  readonly icon: string;
  readonly version: string;
  /** The build day, `YYYY-MM-DD`. */
  readonly date: string;
  readonly extractSize: number;
  readonly extractSha256: string;
  readonly downloadSize: number;
  readonly downloadSha256: string;
}

/**
 * The repository file: one entry, for the Pi 4 and Pi 5 in 64-bit, with Raspberry Pi OS's own customisation format.
 *
 * @param image - The built image.
 * @returns Imager's `os_list` document.
 */
export function imagerList(image: PiImage): object {
  return {
    os_list: [
      {
        name: "Lantern display",
        description: `A wall display for your Lantern (${image.version}). Boots straight into the display and pairs from the app.`,
        icon: image.icon,
        url: image.url,
        extract_size: image.extractSize,
        extract_sha256: image.extractSha256,
        image_download_size: image.downloadSize,
        image_download_sha256: image.downloadSha256,
        release_date: image.date,
        // Raspberry Pi OS Trixie's cloud-init customisation, which the image keeps (pi-gen's ENABLE_CLOUD_INIT).
        init_format: "cloudinit-rpi",
        devices: ["pi5-64bit", "pi4-64bit"],
      },
    ],
  };
}

/** Reads the build's measurements from the command line and prints the file. */
function main(): void {
  const { values } = parseArgs({
    options: {
      url: { type: "string" },
      icon: { type: "string" },
      version: { type: "string" },
      date: { type: "string" },
      "extract-size": { type: "string" },
      "extract-sha256": { type: "string" },
      "download-size": { type: "string" },
      "download-sha256": { type: "string" },
    },
  });
  const need = (name: keyof typeof values): string => {
    const value = values[name];
    if (value === undefined || value === "") throw new Error(`--${name} is required.`);
    return value;
  };
  const image: PiImage = {
    url: need("url"),
    icon: need("icon"),
    version: need("version"),
    date: need("date"),
    extractSize: Number(need("extract-size")),
    extractSha256: need("extract-sha256"),
    downloadSize: Number(need("download-size")),
    downloadSha256: need("download-sha256"),
  };
  process.stdout.write(`${JSON.stringify(imagerList(image), null, 2)}\n`);
}

// Run as a script, not when a test imports it. NOTE: compares paths, as release.ts does, since import.meta.url is
// percent-encoded and argv[1] isn't: from a folder with a space in its name, comparing them as text printed nothing.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
