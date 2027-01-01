// Entry point of @app/core: server-only domain logic and the database client.

// Fails the build if browser code imports this package, which holds server code and secrets (SPEC Section 4.3).
import "server-only";

export { createDb, getDb, setDb, type Db, type Tx } from "./db";
export { createLogger, createSilentLogger, type Logger } from "./logger";
export {
  checkReadiness,
  compareMigrations,
  type AppliedMigration,
  type MigrationStatus,
  type Readiness,
} from "./health";
export {
  ConflictError,
  DomainError,
  ForbiddenError,
  KeysUnreadableError,
  NotFoundError,
  StorageFullError,
  UnauthenticatedError,
  UnavailableError,
  ValidationFailedError,
  type DomainErrorKind,
} from "./errors";
export { ANONYMOUS, describePrincipal, type Principal } from "./principal";
export { getAppEnv, getDbPoolSize, getS3Settings, isKioskMode, type AppEnv } from "./env";
export { assertPlanAllows, getPlan, planAllows, upgradeUrl, type PlanFeature } from "./plan";
export { feedbackUrl, importReportsUrl } from "./feedback";
export {
  SESSION_COOKIE_NAME,
  authOptions,
  changeOwnPassword,
  createAccount,
  createAuth,
  getAccountUser,
  getAuth,
  principalFromSession,
  type AccountUser,
  type Auth,
  type AuthEnv,
  type ChangePasswordOptions,
  type NewAccount,
} from "./auth";
export { TEMPORARY_PASSWORD_HOURS, passwordChangeRequired } from "./auth/temporary-password";
export {
  appSignInLimiter,
  createAppToken,
  listOwnAppTokens,
  principalFromAppToken,
  revokeOwnAppToken,
  type AppSignInOptions,
} from "./app-tokens/app-tokens";
export {
  MEDIA_TICKET_HOURS,
  createMediaTicket,
  principalFromMediaTicket,
  type MediaTicketOptions,
} from "./app-tokens/media-tickets";
export { memberSummary } from "./summary/summary";
export { recordAudit, type AuditEntry } from "./audit";
export {
  decryptSecret,
  deriveKey,
  encryptSecret,
  randomToken,
  SecretKeyMismatchError,
  secretsEqual,
  sha256Hex,
} from "./crypto";
export { reportPersonId } from "./reports/report-ids";
export { setReports } from "./reports/setting";
export {
  OUTBOX_MAX_AGE_DAYS,
  OUTBOX_MAX_REPORTS,
  emptyOutbox,
  keepClientReports,
  recordServerError,
  reportLanguage,
  reportsLimiter,
  trimOutbox,
} from "./reports/outbox";
export {
  glitchtipTarget,
  sendDueReports,
  sentryEvent,
  umamiItems,
  userAgentFor,
  type SendOptions,
  type SendOutcome,
} from "./reports/send";
export {
  householdReports,
  reportsActive,
  reportsStep,
  reportsUrl,
  type StoredReports,
} from "./reports/state";
export {
  getHousehold,
  getHouseholdIntl,
  getHouseholdSettings,
  householdExists,
  parseHouseholdSettings,
  updateHousehold,
  type HouseholdIntl,
} from "./household/household";
export {
  createMember,
  deactivateMember,
  findMemberByUserId,
  getMember,
  listMembers,
  removeMemberLogin,
  setMemberLogin,
  setMemberPin,
  setOwnAvatar,
  setOwnBuddy,
  updateMember,
} from "./members/members";
export { MEMBER_ROLES, authorize, can, type PermissionContext } from "./permissions";
export * from "./calendar";
export * from "./lists";
export * from "./products";
export * from "./stores";
export * from "./dashboard";
export * from "./onboarding";
export * from "./chores";
export * from "./routines";
export * from "./points";
export * from "./meals";
export * from "./recipes";
export * from "./photos";
export * from "./immich";
export * from "./links";
export * from "./uploads";
export * from "./list-sync";
export * from "./recipe-box";
export * from "./inbox";
export * from "./ai";
export * from "./push";
export * from "./rewards";
export * from "./habits";
export * from "./budget";
export * from "./recap";
export * from "./reminders";
export * from "./purge";
export { checkBucket } from "./files/bucket-check";
export { moveUploads } from "./files/move-to-bucket";
export { sweepBucket } from "./files/sweep-bucket";
export {
  photoDirectory,
  removePhotoFiles,
  resolvePhotoPath,
  writePhotoFiles,
  type PhotoFile,
} from "./files/photos";
export { placeholderPng } from "./images/placeholder";
export { ImageDownloadError, downloadImage, type ImageDownloadFailure } from "./images/download";
export { sniffImage, type ImageType } from "./images/sniff";
export * from "./outbound";
export { getIntegrationsStatus } from "./integrations/status";
export {
  calendarInclude,
  eventInclude,
  toCalendarRecord,
  toEventColumns,
  toEventRecord,
} from "./db/calendar";
export * from "./changes";
export * from "./devices";
export * from "./idempotency";
export { uuidv7 } from "./ids";
export { serializable } from "./db/transaction";
export { EXCLUDED_TABLES, EXPORT_FORMAT, exportEverything, type ExportData } from "./export/export";
export { hashPin, verifyPin } from "./members/pin";
export {
  checkSetup,
  completeSetup,
  ensureSetupToken,
  getSetupStatus,
  setupTokenSource,
  verifySetupToken,
  type SetupEnv,
  type SetupResult,
  type SetupTokenSource,
} from "./setup";
export {
  GEOCODING_URL,
  searchPlaces,
  type GeocodingOptions,
} from "./integrations/open-meteo/geocoding";
export {
  FORECAST_DAYS,
  FORECAST_URL,
  fetchForecast,
  type ForecastOptions,
  type ForecastPlace,
} from "./integrations/open-meteo/forecast";
export {
  REFRESH_MINUTES,
  getCurrentWeather,
  getWeatherForecast,
  refreshDueWeather,
  type RefreshOptions,
  type RefreshOutcome,
} from "./weather/weather";
export {
  RECENT_RELEASES,
  fetchLatestRelease,
  fetchNewestRelease,
  recentReleasesUrl,
  type LatestRelease,
  type ReleaseOptions,
} from "./integrations/gitea/releases";
export {
  CHECK_HOURS,
  checkDueUpdate,
  getUpdateStatus,
  isNewerRelease,
  type UpdateCheckOptions,
  type UpdateCheckOutcome,
  type UpdateEnv,
} from "./updates/updates";
export { seedDemo, seedDemoIfEmpty, type SeedOptions, type SeedResult } from "./seed/seed";
export { DEMO_ADMIN_EMAIL, DEMO_TIME_ZONE, demoPlan, type DemoPlan } from "./seed/plan";
export { RESET_DEMO_QUEUE, bucketToReset, resetToDemo, type ResetRequester } from "./seed/reset";
export { sendJob } from "./jobs/queue";
export {
  NIGHTLY_HOUR,
  backupAndPrune,
  backupDirectory,
  nightlyBackupDue,
  isBackupDue,
  libpqEnvironment,
  listBackups,
  openBackup,
  pruneBackups,
  backupRetention,
  DEFAULT_BACKUPS_KEPT,
  runBackup,
  type BackupFile,
  type BackupRetention,
  type DumpFunction,
  type OpenedBackup,
} from "./backups/backups";
export {
  getStorageUsage,
  type DiskSpace,
  type StatDisk,
  type StorageUsageOptions,
} from "./storage/usage";
export { backfillPhotoSizes } from "./storage/backfill";
export { getKeyHealth, resetUnreadableKeys, type KeyHealthDeps } from "./key-health/key-health";
export {
  DEFAULT_INTERVAL_MINUTES,
  importEvents,
  subscribeCalendar,
  syncCalendarNow,
  syncDueFeeds,
  syncFeed,
  type NewSubscription,
  type SyncOptions,
  type SyncOutcome,
} from "./feeds/sync";
export { FeedError, fetchFeed, feedUrlCandidates, type FeedFetchOptions } from "./feeds/fetch";
export { parseFeed, type ParsedEvent, type ParsedFeed } from "./feeds/parse";
export { clearPinLockout, resetPassword, setPin } from "./admin/admin";
export {
  BlockedAddressError,
  allowedPrivateHosts,
  createGuardedFetch,
  isPrivateAddress,
  type GuardOptions,
} from "./net/guarded-fetch";
