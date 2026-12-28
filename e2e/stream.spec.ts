// stream.spec.ts: SPEC Section 4.4 on the runtime image.

// A signed-in client's event stream opens through the standalone server unbuffered (the first bytes arrive before any
// event does), and a change committed by another request reaches it within two seconds.

import { expect, test } from "@playwright/test";
import { E2E_AUTH } from "./household.ts";

test.use({ storageState: E2E_AUTH.admin });

test("the stream's first bytes arrive at once, not when the response ends", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();

  // With `compress: false` the standalone server must not buffer; a buffered stream would deliver nothing here.
  const first = await page.evaluate(async () => {
    const controller = new AbortController();
    const response = await fetch("/api/v1/stream", { signal: controller.signal });
    const reader = response.body?.getReader();
    if (reader === undefined) throw new Error("No body.");
    const chunk = await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          reject(new Error("No bytes within two seconds."));
        }, 2000);
      }),
    ]);
    controller.abort();
    const bytes: unknown = chunk.value;
    return bytes instanceof Uint8Array ? new TextDecoder().decode(bytes) : "";
  });
  expect(first).toContain(": connected");
});

test("a member change reaches an open stream within two seconds", async ({ page }) => {
  await page.goto("/app");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();

  const elapsed = await page.evaluate(async () => {
    const source = new EventSource("/api/v1/stream");
    await new Promise<void>((resolve, reject) => {
      source.addEventListener("open", () => {
        resolve();
      });
      source.addEventListener("error", () => {
        reject(new Error("The stream failed to open."));
      });
    });
    const changed = new Promise<string>((resolve) => {
      source.addEventListener("changed", (event) => {
        resolve((event as unknown as { data: string }).data);
      });
    });
    const members = (await (await fetch("/api/v1/members")).json()) as {
      id: string;
      name: string;
    }[];
    const me = members[0];
    if (me === undefined) throw new Error("No members.");
    // A real change: a PATCH that changes nothing is a no-op and publishes nothing.
    const rename = (name: string) =>
      fetch(`/api/v1/members/${me.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
    const started = performance.now();
    const patch = await rename(`${me.name} (renamed)`);
    if (!patch.ok) throw new Error(`PATCH answered ${String(patch.status)}`);
    const data = await Promise.race([
      changed,
      new Promise<string>((_, reject) => {
        setTimeout(() => {
          reject(new Error("No changed event within two seconds."));
        }, 2000);
      }),
    ]);
    const elapsedMs = performance.now() - started;
    source.close();
    await rename(me.name);
    if (!data.includes('"member"')) throw new Error(`Unexpected notice ${data}`);
    return elapsedMs;
  });
  expect(elapsed).toBeLessThan(2000);
});
