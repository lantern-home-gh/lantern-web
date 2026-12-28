// index.ts: the setup module's public surface.

export { checkSetup, completeSetup, getSetupStatus, type SetupResult } from "./setup";
export {
  ensureSetupToken,
  setupTokenSource,
  verifySetupToken,
  type SetupEnv,
  type SetupTokenSource,
} from "./token";
