// pglite.ts: @app/core's database on PGlite, PostgreSQL in WebAssembly, for the demo that runs in the browser.

// The server has a pool of connections; PGlite is one session. Lantern opens one transaction while another is open in a
// few places: a core function opening its own inside a caller's, and, until #1340, every idempotent write, whose key's
// row was stored in one transaction while the handler ran its own (idempotency.ts). On a server those are two
// connections. On one session, PGlite's exclusive transaction lock made the inner one wait for the outer forever. So this adapter runs every transaction on the one session and
// nests them: the outermost is BEGIN, any opened while it's open is a savepoint, and its COMMIT and ROLLBACK release or
// roll back to that savepoint (docs/decisions/1292-browser-demo.md).
//
// That holds only while one request runs at a time, which the demo's server makes sure of: two requests' transactions
// interleaved on one session can't be told apart from nested ones. And an outer rollback takes an inner transaction's
// committed work with it, where on a server the inner commit would stand.

import type { PGlite } from "@electric-sql/pglite";
import type {
  IsolationLevel,
  SqlDriverAdapter,
  SqlDriverAdapterFactory,
  SqlQuery,
  SqlResultSet,
  Transaction,
} from "@prisma/driver-adapter-utils";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { CHANGE_CHANNEL, decodeChangeNotice } from "../changes/notify";
import type { ChangeListener, ChangeSubscriber } from "../changes/listener";
import { PrismaClient } from "../generated/prisma/client";
import type { Db } from "./index";

/** One migration's SQL, as Prisma writes it in `prisma/migrations/<name>/migration.sql`. */
export interface Migration {
  readonly name: string;
  readonly sql: string;
}

/** The name Prisma's errors and logs give this adapter. */
const ADAPTER_NAME = "lantern-pglite";

/**
 * Applies migrations to a PGlite database, in the order given, as `prisma migrate deploy` would apply them to a new
 * one. It keeps no `_prisma_migrations` table, since nothing migrates a demo database later.
 *
 * @param pglite - The database, new and empty.
 * @param migrations - Every migration, in name order.
 * @returns Once the last one is applied.
 * @throws Whatever PGlite throws for a migration that fails; the ones before it stay applied.
 * Side effects: creates the schema in the database.
 */
export async function applyMigrations(
  pglite: PGlite,
  migrations: readonly Migration[],
): Promise<void> {
  for (const migration of migrations) {
    await pglite.exec(migration.sql);
  }
}

/** What every adapter object reports to Prisma. */
const INFO = { provider: "postgres", adapterName: ADAPTER_NAME } as const;

/** The one session: the open transactions, and the statements that open and close savepoints. */
class Session {
  /** How many transactions are open, the outermost counting one. */
  depth = 0;

  /** Numbers the savepoints around lone queries, so two never share a name. */
  private lone = 0;

  /** Lone queries run one at a time, since releasing a savepoint also releases every one opened after it. */
  private loneTail: Promise<unknown> = Promise.resolve();

  /**
   * Wraps the community adapter's connection to the session.
   *
   * @param base - The community adapter's connection, for its conversions between PGlite's values and Prisma's.
   */
  constructor(readonly base: SqlDriverAdapter) {}

  /**
   * Runs a statement with no parameters and no result, such as SAVEPOINT.
   *
   * @param sql - The statement.
   * @returns Once it has run.
   */
  async run(sql: string): Promise<void> {
    await this.base.executeRaw({ sql, args: [], argTypes: [] });
  }

  /**
   * Runs a query sent outside any transaction. While one is open, it runs inside a savepoint of its own, so a failure
   * rolls back only the query, as it would on a connection of its own, instead of aborting the open transaction.
   *
   * @param work - The query.
   * @returns The query's result.
   * @throws Whatever the query throws, once its savepoint is rolled back.
   */
  async alone<T>(work: () => Promise<T>): Promise<T> {
    if (this.depth === 0) return work();
    const turn = this.loneTail.then(async () => {
      this.lone += 1;
      const savepoint = `lantern_query_${String(this.lone)}`;
      await this.run(`SAVEPOINT ${savepoint}`);
      try {
        const result = await work();
        await this.run(`RELEASE SAVEPOINT ${savepoint}`);
        return result;
      } catch (error) {
        await this.run(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await this.run(`RELEASE SAVEPOINT ${savepoint}`);
        throw error;
      }
    });
    this.loneTail = turn.catch(() => undefined);
    return turn;
  }
}

/** A transaction on the session: BEGIN when it's the outermost, a savepoint inside another. */
class NestedTransaction implements Transaction {
  readonly provider = INFO.provider;
  readonly adapterName = INFO.adapterName;
  /** Prisma sends COMMIT and ROLLBACK through the transaction itself, so a nested one can turn them into savepoints. */
  readonly options = { usePhantomQuery: false };
  private readonly savepoint: string;

  /**
   * A transaction at a depth on the session.
   *
   * @param session - The session it runs on.
   * @param level - 1 for the outermost transaction, 2 for one opened inside it, and so on.
   */
  constructor(
    private readonly session: Session,
    private readonly level: number,
  ) {
    this.savepoint = `lantern_tx_${String(level)}`;
  }

  /**
   * The statement to send: for a nested transaction, its COMMIT releases its savepoint and its ROLLBACK rolls back to
   * it, leaving the outer transaction open; everything else unchanged.
   *
   * @param sql - The statement Prisma sent.
   * @returns The statement to run.
   */
  private statement(sql: string): string {
    if (this.level === 1) return sql;
    const verb = sql.trim().toUpperCase();
    if (verb === "COMMIT") return `RELEASE SAVEPOINT ${this.savepoint}`;
    if (verb === "ROLLBACK") return `ROLLBACK TO SAVEPOINT ${this.savepoint}`;
    return sql;
  }

  /**
   * Runs a query in the transaction.
   *
   * @param query - A query in the transaction.
   * @returns Its rows.
   */
  queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    return this.session.base.queryRaw({ ...query, sql: this.statement(query.sql) });
  }

  /**
   * Runs a statement in the transaction, a nested COMMIT or ROLLBACK turned into its savepoint's.
   *
   * @param query - A statement in the transaction.
   * @returns The rows it changed.
   */
  executeRaw(query: SqlQuery): Promise<number> {
    return this.session.base.executeRaw({ ...query, sql: this.statement(query.sql) });
  }

  /**
   * Called after Prisma's COMMIT has run.
   *
   * @returns Once the session knows the transaction is over.
   */
  commit(): Promise<void> {
    this.session.depth -= 1;
    return Promise.resolve();
  }

  /**
   * Called after Prisma's ROLLBACK has run.
   *
   * @returns Once the session knows the transaction is over.
   */
  rollback(): Promise<void> {
    this.session.depth -= 1;
    return Promise.resolve();
  }

  /**
   * Opens a savepoint of Prisma's own inside the transaction.
   *
   * @param name - A savepoint Prisma opens inside the transaction.
   * @returns Once it's open.
   */
  createSavepoint(name: string): Promise<void> {
    return this.session.run(`SAVEPOINT ${name}`);
  }

  /**
   * Rolls back to a savepoint of Prisma's own.
   *
   * @param name - The savepoint to roll back to.
   * @returns Once rolled back.
   */
  rollbackToSavepoint(name: string): Promise<void> {
    return this.session.run(`ROLLBACK TO SAVEPOINT ${name}`);
  }

  /**
   * Releases a savepoint of Prisma's own.
   *
   * @param name - The savepoint to release.
   * @returns Once released.
   */
  releaseSavepoint(name: string): Promise<void> {
    return this.session.run(`RELEASE SAVEPOINT ${name}`);
  }
}

/** The connection Prisma holds: queries outside transactions, and the transactions it opens. */
class SessionAdapter implements SqlDriverAdapter {
  readonly provider = INFO.provider;
  readonly adapterName = INFO.adapterName;

  /**
   * The connection on the session.
   *
   * @param session - The one session.
   * @param pglite - Its database, for scripts.
   */
  constructor(
    private readonly session: Session,
    private readonly pglite: PGlite,
  ) {}

  /**
   * Runs a query outside any transaction.
   *
   * @param query - A query outside any transaction.
   * @returns Its rows.
   */
  queryRaw(query: SqlQuery): Promise<SqlResultSet> {
    return this.session.alone(() => this.session.base.queryRaw(query));
  }

  /**
   * Runs a statement outside any transaction.
   *
   * @param query - A statement outside any transaction.
   * @returns The rows it changed.
   */
  executeRaw(query: SqlQuery): Promise<number> {
    return this.session.alone(() => this.session.base.executeRaw(query));
  }

  /**
   * Runs several statements at once.
   *
   * @param script - Several statements, as one string.
   * @returns Once they've run.
   */
  async executeScript(script: string): Promise<void> {
    await this.pglite.exec(script);
  }

  /**
   * Opens a transaction: BEGIN, with its isolation level, when none is open, or a savepoint inside the open one.
   *
   * @param isolationLevel - The outermost transaction's isolation level; a nested one runs at its outer one's.
   * @returns The transaction.
   * @throws Whatever PGlite throws for the BEGIN or SAVEPOINT, with the session's count put back.
   */
  async startTransaction(isolationLevel?: IsolationLevel): Promise<Transaction> {
    this.session.depth += 1;
    const level = this.session.depth;
    try {
      if (level === 1) {
        await this.session.run("BEGIN");
        if (isolationLevel !== undefined) {
          await this.session.run(`SET TRANSACTION ISOLATION LEVEL ${isolationLevel}`);
        }
      } else {
        await this.session.run(`SAVEPOINT lantern_tx_${String(level)}`);
      }
    } catch (error) {
      this.session.depth -= 1;
      throw error;
    }
    return new NestedTransaction(this.session, level);
  }

  /**
   * Tells Prisma what it may assume of the database.
   *
   * @returns PostgreSQL's joins.
   */
  getConnectionInfo(): { supportsRelationJoins: boolean } {
    return { supportsRelationJoins: true };
  }

  /**
   * Disposes of the connection, which holds nothing: the caller owns the PGlite database.
   *
   * @returns At once.
   */
  dispose(): Promise<void> {
    return Promise.resolve();
  }
}

/** Prisma's entry point: one connection, on the one session. */
class SessionAdapterFactory implements SqlDriverAdapterFactory {
  readonly provider = INFO.provider;
  readonly adapterName = INFO.adapterName;

  /**
   * Prisma's entry point to a PGlite database.
   *
   * @param pglite - The database.
   */
  constructor(private readonly pglite: PGlite) {}

  /**
   * Connects to the session, through the community adapter's conversions.
   *
   * @returns The connection Prisma holds.
   */
  async connect(): Promise<SqlDriverAdapter> {
    const base = await new PrismaPGlite(this.pglite).connect();
    return new SessionAdapter(new Session(base), this.pglite);
  }
}

/**
 * A Prisma client on a PGlite database, its transactions nested on the one session.
 *
 * @param pglite - The database.
 * @returns The client, for `setDb` and everything that takes a `Db`.
 */
export function createPgliteDb(pglite: PGlite): Db {
  return new PrismaClient({ adapter: new SessionAdapterFactory(pglite) });
}

/** A change listener on PGlite, as the change stream subscribes to one. */
export interface PgliteChangeListener extends Pick<ChangeListener, "subscribe"> {
  /** Settles once PGlite listens, before which notices would be missed. */
  readonly ready: Promise<void>;
}

/**
 * Relays the change notices `publishChange` sends, as the server's `ChangeListener` does from its LISTEN connection,
 * but from PGlite's own `listen`: the session that commits a write hears its notice once the transaction commits.
 *
 * @param pglite - The database.
 * @returns The listener, for the change stream.
 * Side effects: LISTENs on the change channel for the database's lifetime.
 */
export function listenToChanges(pglite: PGlite): PgliteChangeListener {
  const subscribers = new Set<ChangeSubscriber>();
  const ready = pglite
    .listen(CHANGE_CHANNEL, (payload) => {
      const notice = decodeChangeNotice(payload);
      if (notice === null) return;
      for (const subscriber of subscribers) subscriber.onChange(notice);
    })
    .then(() => undefined);
  return {
    ready,
    subscribe(subscriber) {
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
      };
    },
  };
}
