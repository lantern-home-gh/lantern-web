// mutations.ts: the writes the Family screen makes through /api/v1/members.

// Each one carries an Idempotency-Key and invalidates every member query on success, so the list and the editor
// refetch; the change notices do the same for other devices.

"use client";

import {
  apiFetch,
  memberSchema,
  type Member,
  type MemberUpdateBody,
  type NewMemberBody,
  type OwnAvatar,
  type OwnBuddy,
} from "@app/shared";
import * as z from "zod";
import { useApiMutation } from "@/lib/api-mutation";

/**
 * Adds a member.
 *
 * @returns The mutation; its input is the POST body.
 */
export function useCreateMember() {
  return useApiMutation(
    (body: NewMemberBody, headers) =>
      apiFetch(memberSchema, "/members", { method: "POST", body, headers }),
    ["member"],
  );
}

/**
 * Changes a member's fields, role, or `active` flag.
 *
 * @returns The mutation; its input is the id and the PATCH body.
 */
export function useUpdateMember() {
  return useApiMutation(
    ({ id, body }: { id: string; body: MemberUpdateBody }, headers) =>
      apiFetch(memberSchema, `/members/${id}`, { method: "PATCH", body, headers }),
    ["member"],
  );
}

/**
 * Sets the signed-in member's own buddy (`PUT /me/buddy`), refreshing the members and the signed-in member.
 *
 * @returns The mutation; its input is the buddy, or null for none.
 */
export function useSetOwnBuddy() {
  return useApiMutation(
    ({ buddyId }: OwnBuddy, headers) =>
      apiFetch(memberSchema, "/me/buddy", { method: "PUT", body: { buddyId }, headers }),
    ["member", "me"],
  );
}

/**
 * Sets the signed-in member's own photo avatar (`PUT /me/avatar`), refreshing the members and the signed-in member.
 *
 * @returns The mutation; its input is a picture or a library photo, or null for none.
 */
export function useSetOwnAvatar() {
  return useApiMutation(
    ({ photoId }: OwnAvatar, headers) =>
      apiFetch(memberSchema, "/me/avatar", { method: "PUT", body: { photoId }, headers }),
    ["member", "me"],
  );
}

/**
 * Sets or replaces a member's PIN.
 *
 * @returns The mutation; its input is the id and the digits.
 */
export function useSetPin() {
  return useApiMutation(
    ({ id, pin }: { id: string; pin: string }, headers) =>
      apiFetch(z.undefined(), `/members/${id}/pin`, { method: "PUT", body: { pin }, headers }),
    ["member"],
  );
}

/**
 * Gives a member a login, or resets it.
 *
 * @returns The mutation; its input is the id, email, and password.
 */
export function useSetLogin() {
  return useApiMutation(
    (
      { id, email, password }: { id: string; email: string; password: string },
      headers,
    ): Promise<Member> =>
      apiFetch(memberSchema, `/members/${id}/login`, {
        method: "PUT",
        body: { email, password },
        headers,
      }),
    ["member"],
  );
}

/**
 * Removes a member's login.
 *
 * @returns The mutation; its input is the id.
 */
export function useRemoveLogin() {
  return useApiMutation(
    ({ id }: { id: string }, headers) =>
      apiFetch(memberSchema, `/members/${id}/login`, { method: "DELETE", headers }),
    ["member"],
  );
}
