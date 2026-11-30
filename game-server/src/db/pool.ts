import { Pool, type PoolClient, type QueryResultRow } from 'pg';

export interface SqlQueryResult<Row extends QueryResultRow = QueryResultRow> {
  readonly rows: readonly Row[];
  readonly rowCount: number | null;
}

export interface SqlExecutor {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: ReadonlyArray<unknown>
  ): Promise<SqlQueryResult<Row>>;
}

export interface DatabaseClient {
  query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: ReadonlyArray<unknown>
  ): Promise<SqlQueryResult<Row>>;
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class PgPoolDatabase implements DatabaseClient {
  public constructor(private readonly pool: Pool) {}

  public async query<Row extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: ReadonlyArray<unknown>
  ): Promise<SqlQueryResult<Row>> {
    const res = await this.pool.query<Row>(text, params ? [...params] : undefined);
    return { rows: res.rows, rowCount: res.rowCount };
  }

  public async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const executor: SqlExecutor = {
        query: async <Row extends QueryResultRow = QueryResultRow>(
          text: string,
          params?: ReadonlyArray<unknown>
        ): Promise<SqlQueryResult<Row>> => {
          const res = await client.query<Row>(text, params ? [...params] : undefined);
          return { rows: res.rows, rowCount: res.rowCount };
        },
      };
      const result = await fn(executor);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure when underlying connection already closed
      }
      throw err;
    } finally {
      client.release();
    }
  }

  public async close(): Promise<void> {
    await this.pool.end();
  }
}

export function normalizePostgresUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('postgresql+asyncpg://')) {
    return 'postgresql://' + trimmed.slice('postgresql+asyncpg://'.length);
  }
  if (trimmed.startsWith('postgres://')) {
    return 'postgresql://' + trimmed.slice('postgres://'.length);
  }
  return trimmed;
}

export function createPostgresDatabase(connectionString: string, maxPoolSize = 15): DatabaseClient {
  const pool = new Pool({
    connectionString: normalizePostgresUrl(connectionString),
    max: maxPoolSize,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  return new PgPoolDatabase(pool);
}

interface PgliteRunnerLike {
  exec(sql: string): Promise<Array<{ rows?: unknown[]; affectedRows?: number }>>;
  query<T>(
    sql: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; affectedRows?: number }>;
}

async function runPgliteQuery<Row extends QueryResultRow = QueryResultRow>(
  runner: PgliteRunnerLike,
  text: string,
  params?: ReadonlyArray<unknown>
): Promise<SqlQueryResult<Row>> {
  if (!params || params.length === 0) {
    const results = await runner.exec(text);
    const last = results[results.length - 1];
    return {
      rows: (last?.rows ?? []) as Row[],
      rowCount: last?.affectedRows ?? last?.rows?.length ?? 0,
    };
  }
  const res = await runner.query<Row>(text, [...params]);
  return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
}

/**
 * Local-dev embedded PostgreSQL adapter backed by @electric-sql/pglite.
 * Allows running the authoritative Colyseus server without an external Postgres daemon.
 */
export async function createPgliteDatabase(dataDir?: string): Promise<DatabaseClient> {
  const { PGlite } = await import('@electric-sql/pglite');
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;

  return {
    query: <Row extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: ReadonlyArray<unknown>
    ) => runPgliteQuery<Row>(pg as unknown as PgliteRunnerLike, text, params),
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) =>
        fn({
          query: <Row extends QueryResultRow = QueryResultRow>(
            text: string,
            params?: ReadonlyArray<unknown>
          ) => runPgliteQuery<Row>(tx as unknown as PgliteRunnerLike, text, params),
        })
      );
    },
    async close(): Promise<void> {
      await pg.close();
    },
  };
}
