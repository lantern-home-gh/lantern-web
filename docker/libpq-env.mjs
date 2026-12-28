// libpq-env.mjs: prints DATABASE_URL as libpq's environment variables, as `export` lines docker/entrypoint.sh evals,
// so psql and pg_dump connect without the password on their command line.

// `ps` shows every process's command line to every user of the host, while a process's environment is readable only
// by its own user and root. The variables are the worker's backups' (libpqEnvironment in
// packages/core/src/backups/backups.ts): PGHOST, PGPORT, PGUSER, PGPASSWORD, PGDATABASE, and PGSSLMODE, each only
// when the URL has it. The entrypoint can't import that module, since the image keeps core's source out, and a POSIX
// shell can't decode the URL's percent escapes, hence this script, which Bun runs. Run as `bun libpq-env.mjs`.

/**
 * Quotes a value for a POSIX shell's eval: nothing inside single quotes is special, and a single quote in the value
 * closes the quotes, is escaped, and opens them again.
 *
 * @param {string} value - Any text.
 * @returns {string} The value as one shell word.
 */
function quote(value) {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/**
 * A postgres:// URL as libpq's environment variables, as libpqEnvironment in @app/core reads it.
 *
 * @param {string} databaseUrl - The URL.
 * @returns {Record<string, string>} The variables the URL gives a value.
 * @throws {TypeError} When it isn't a URL; {URIError} when a part has a malformed percent escape.
 */
function libpqEnvironment(databaseUrl) {
  const url = new URL(databaseUrl);
  const env = {};
  if (url.hostname !== "") env.PGHOST = url.hostname.replace(/^\[|\]$/g, "");
  if (url.port !== "") env.PGPORT = url.port;
  if (url.username !== "") env.PGUSER = decodeURIComponent(url.username);
  if (url.password !== "") env.PGPASSWORD = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (database !== "") env.PGDATABASE = database;
  const sslmode = url.searchParams.get("sslmode");
  if (sslmode !== null) env.PGSSLMODE = sslmode;
  return env;
}

let env;
try {
  env = libpqEnvironment(process.env.DATABASE_URL ?? "");
} catch {
  // NOTE: caught and not printed: Bun prints an uncaught URL error with its `input`, the URL, password and all, into
  // the container's log.
  console.error("libpq-env: DATABASE_URL isn't a postgres:// URL libpq can read; see .env.example");
  process.exit(1);
}
for (const [name, value] of Object.entries(env)) console.log(`export ${name}=${quote(value)}`);
