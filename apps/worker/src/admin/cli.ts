// cli.ts: lantern-admin, the operator's command line inside the worker container: print the setup token, load the demo
// household, reset a password, clear or set a PIN.

// It talks to the database directly, so it is for whoever can run commands in the container; every change is audited as
// the system.

import {
  DomainError,
  clearPinLockout,
  createSilentLogger,
  ensureSetupToken,
  getAuth,
  getDb,
  resetPassword,
  seedDemo,
  setPin,
  type Auth,
  type Db,
} from "@app/core";

/** Where the command writes: what it reports, and what went wrong. */
export interface AdminIo {
  out(line: string): void;
  err(line: string): void;
}

export interface AdminDeps {
  readonly db?: Db;
  readonly auth?: Auth;
  readonly env?: Readonly<Record<string, string | undefined>>;
}

const USAGE = `Usage: lantern-admin <command> [options]

Commands:
  setup-token                          Print the token first-run setup asks for (only before setup).
  seed                                 Load the demo household into an empty database and print its admin login.
  reset-password --email <email>       Give a login a new random password and sign it out everywhere.
  clear-pin-lockout --member <name|id> Let a member try their PIN again at once.
  set-pin --member <name|id> [--pin <digits>]
                                       Set an adult's or admin's PIN (4 to 6 digits; random when --pin is
                                       left out).
  help                                 Show this.`;

/**
 * Runs one command.
 *
 * @param argv - The arguments after the program name.
 * @param io - Where to write.
 * @param deps - The database, Better Auth, and environment; the process's own by default.
 * @returns The exit code: 0 done, 1 refused or failed (with the reason on `err`), 2 a usage error.
 * Side effects: those of the command; see each case.
 */
export async function runAdmin(
  argv: readonly string[],
  io: AdminIo,
  deps: AdminDeps = {},
): Promise<number> {
  const [command, ...rest] = argv;
  const flags = parseFlags(rest);
  if (flags === null) {
    io.err(USAGE);
    return 2;
  }
  const db = deps.db ?? getDb();
  const env = deps.env ?? process.env;
  try {
    switch (command) {
      case "setup-token": {
        const token = await ensureSetupToken(db, env);
        if (token === null) {
          io.err("Setup is complete; there is no setup token any more.");
          return 1;
        }
        io.out(token.source === "env" ? `${token.token} (from APP_SETUP_TOKEN)` : token.token);
        return 0;
      }
      case "seed": {
        // The seeder logs the credentials; here they are printed instead, once, so they go to this command's
        // output rather than the worker's log.
        const result = await seedDemo(db, {
          auth: deps.auth ?? getAuth(),
          logger: createSilentLogger(),
        });
        io.out("Demo household loaded. Sign in with:");
        io.out(`  email:    ${result.email}`);
        io.out(`  password: ${result.password}`);
        io.out(`  PIN:      ${result.pin}`);
        return 0;
      }
      case "reset-password": {
        const email = flags.get("email");
        if (email === undefined) return usage(io, "reset-password needs --email.");
        const result = await resetPassword(db, email, deps.auth ?? getAuth());
        io.out(`New password for ${result.email}: ${result.password}`);
        io.out("Every session of this login was signed out.");
        io.out(
          `It works until ${result.expiresAt.toString()}, and only to choose a new password at the next sign-in.`,
        );
        return 0;
      }
      case "clear-pin-lockout": {
        const member = flags.get("member");
        if (member === undefined) return usage(io, "clear-pin-lockout needs --member.");
        const result = await clearPinLockout(db, member);
        io.out(`${result.name} can enter their PIN again.`);
        return 0;
      }
      case "set-pin": {
        const member = flags.get("member");
        if (member === undefined) return usage(io, "set-pin needs --member.");
        const result = await setPin(db, member, flags.get("pin"));
        io.out(`${result.name}'s PIN is now ${result.pin}.`);
        return 0;
      }
      case "help":
      case undefined:
        io.out(USAGE);
        return command === undefined ? 2 : 0;
      default:
        return usage(io, `Unknown command: ${command}.`);
    }
  } catch (error) {
    // A refusal the domain explains (an unknown email, a wrong PIN shape, a database that isn't empty) is the
    // operator's to fix; anything else is a bug and keeps its stack.
    if (error instanceof DomainError) {
      io.err(error.message);
      return 1;
    }
    throw error;
  }
}

/**
 * Reports a usage error.
 *
 * @param io - Where to write.
 * @param message - What was wrong.
 * @returns 2.
 */
function usage(io: AdminIo, message: string): number {
  io.err(message);
  io.err(USAGE);
  return 2;
}

/**
 * Reads `--name value` pairs.
 *
 * @param args - The arguments after the command.
 * @returns The flags, or `null` when an argument isn't a flag with a value.
 */
function parseFlags(args: readonly string[]): Map<string, string> | null {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i += 2) {
    const name = args[i];
    const value = args[i + 1];
    if (name === undefined || !name.startsWith("--") || value === undefined) return null;
    flags.set(name.slice(2), value);
  }
  return flags;
}
