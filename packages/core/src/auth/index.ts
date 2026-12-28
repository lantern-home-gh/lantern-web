// index.ts: the auth module's public surface.

export {
  SESSION_COOKIE_NAME,
  authOptions,
  createAuth,
  getAuth,
  type Auth,
  type AuthEnv,
} from "./auth";
export { principalFromSession } from "./session";
export { createAccount, getAccountUser, type AccountUser, type NewAccount } from "./account";
export { changeOwnPassword, passwordChangeLimiter, type ChangePasswordOptions } from "./password";
export {
  TEMPORARY_PASSWORD_HOURS,
  passwordChangeRequired,
  temporaryPasswordState,
  type TemporaryPasswordState,
} from "./temporary-password";
