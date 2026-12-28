// mutations.ts: the writes the Displays settings make through /api/v1/devices. Each one carries an Idempotency-Key
// and refreshes the devices (the display itself refetches its record on the change notice).

"use client";

import { apiFetch, deviceSchema, type Device, type DeviceUpdateBody } from "@app/shared";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Changes a display's name, orientation, default view, or settings (`PATCH /devices/:id`).
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateDevice() {
  return useApiMutation(
    ({ id, body }: { id: string; body: DeviceUpdateBody }, headers): Promise<Device> =>
      apiFetch(deviceSchema, `/devices/${id}`, { method: "PATCH", body, headers }),
    ["device"],
  );
}
