// errors.ts: the errors domain logic throws when a request can't be carried out, each mapped to an HTTP status by the
// route wrapper. Messages are written for the person using the app; they may be shown as the problem's `detail`.

/** What kind of failure a domain error is; the wrapper maps each to a status (401, 403, 404, 409, 422). */
export type DomainErrorKind =
  "unauthenticated" | "forbidden" | "not_found" | "conflict" | "validation_failed" | "unavailable";

/** Base of every error the wrapper translates. Anything else thrown is a bug and becomes a bare 500. */
export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind;
  /** The problem's `code`: the kind by default, or something more specific a client can branch on. */
  readonly code: string | undefined;

  /**
   * Creates the error.
   *
   * @param message - For the person, safe to show.
   * @param code - A specific machine-readable code, such as `household_exists`; defaults to the kind.
   */
  constructor(message: string, code?: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
  }
}

/** The request needs a signed-in user or a paired device, and has neither. */
export class UnauthenticatedError extends DomainError {
  override readonly kind = "unauthenticated";
}

/** The principal exists but may not do this. */
export class ForbiddenError extends DomainError {
  override readonly kind = "forbidden";
}

/** The record doesn't exist, or the principal may not know whether it does. */
export class NotFoundError extends DomainError {
  override readonly kind = "not_found";
}

/** The request conflicts with the current state, such as a second setup or a stale edit. */
export class ConflictError extends DomainError {
  override readonly kind = "conflict";
}

/**
 * A photo someone sent can't be kept: it would take the household's uploaded photos past their limit
 * (storage/limit.ts). 409 `storage_full`.
 */
export class StorageFullError extends ConflictError {
  /** Creates the error. */
  constructor() {
    super("There's no room for more uploaded photos.", "storage_full");
  }
}

/**
 * A key pair kept sealed under `APP_SECRET_KEY` (the push or the link pair) can't be read with this one, as after a
 * restore under another key: 409 `keys_unreadable`. Nothing replaces it but an admin's reset in Settings, so putting
 * the old key back brings everything back until then (#1942).
 */
export class KeysUnreadableError extends ConflictError {
  /** Which pair. */
  readonly which: "push" | "links";

  /**
   * Creates the error.
   *
   * @param which - Which pair can't be read.
   */
  constructor(which: "push" | "links") {
    super(
      "Lantern can't read this key with the server's APP_SECRET_KEY. Put the old one back, or an admin resets it in Settings.",
      "keys_unreadable",
    );
    this.which = which;
  }
}

/** The input is well-formed but breaks a rule, such as an event that ends before it starts. */
export class ValidationFailedError extends DomainError {
  override readonly kind = "validation_failed";
}

/** A service Lantern depends on for this request (an integration) can't be reached or answered badly: 502. */
export class UnavailableError extends DomainError {
  readonly kind = "unavailable";
}
