// constants.ts: values shared by the server and the clients.

/** Path prefix of every versioned REST endpoint (SPEC Section 7). */
export const API_BASE_PATH = "/api/v1";

/** Better Auth's own bounds for a password; its sign-in endpoint rejects anything outside them. */
export const PASSWORD_LENGTH = { min: 8, max: 128 } as const;
