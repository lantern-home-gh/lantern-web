// index.ts: the devices module's public surface: pairing, the device principal and cookie, and device management.

export { AttemptLimiter, elevateDevice, endElevation } from "./elevation";
export {
  SECURE_DEVICE_COOKIE_NAME,
  activeElevation,
  deviceInclude,
  clearDeviceCookie,
  deviceCookie,
  getDevice,
  listDevices,
  principalFromDevice,
  readDeviceCookie,
  reportScreen,
  revokeDevice,
  toDevice,
  updateDevice,
} from "./devices";
export {
  approvePairingCode,
  createPairedDisplay,
  createPairingCode,
  generateCode,
  pollPairingCode,
  purgeExpiredCodes,
  type PollResult,
} from "./pairing";
