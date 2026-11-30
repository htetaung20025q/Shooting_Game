import 'dotenv/config';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadServerConfig } from './config/serverConfig.js';
import { runMigrations } from './db/migrate.js';
import { createPgliteDatabase, createPostgresDatabase } from './db/pool.js';
import { bootstrapGameServer } from './server/bootstrapServer.js';
import { createStructuredLogger } from './utils/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolveMigrationsDir(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(__dirname, '../migrations'),
    path.resolve(__dirname, '../../../migrations'),
  ].filter((p): p is string => Boolean(p && p.trim()));

  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  throw new Error(`Unable to locate migrations directory in: ${candidates.join(', ')}`);
}

async function main(): Promise<void> {
  const config = loadServerConfig(process.env);
  const logger = createStructuredLogger(config.logLevel);
  const useLocalPglite =
    process.env.USE_LOCAL_PGLITE === 'true' || config.databaseUrl.startsWith('pglite://');
  const pgliteDir = config.databaseUrl.startsWith('pglite://')
    ? config.databaseUrl.slice('pglite://'.length)
    : process.env.PGLITE_DATA_DIR?.trim() || path.resolve(process.cwd(), '.local_mp_pgdata');

  const db = useLocalPglite
    ? await createPgliteDatabase(pgliteDir)
    : createPostgresDatabase(config.databaseUrl);

  if (useLocalPglite) {
    logger.warn({ pgliteDir }, 'Using local embedded PGlite PostgreSQL storage (dev mode)');
  }

  const migrationsDir = resolveMigrationsDir();
  const applied = await runMigrations(db, migrationsDir);
  if (applied.length > 0) {
    logger.info({ applied }, 'Applied PostgreSQL multiplayer migrations');
  }

  const instance = bootstrapGameServer({ config, db, logger });
  await instance.listen();

  let shuttingDown = false;
  const handleSignal = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Received shutdown signal');
    void instance.shutdown().then(
      () => process.exit(0),
      (err) => {
        logger.error({ err }, 'Error during graceful shutdown');
        process.exit(1);
      }
    );
  };

  process.on('SIGINT', () => handleSignal('SIGINT'));
  process.on('SIGTERM', () => handleSignal('SIGTERM'));
}

void main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal multiplayer game-server startup error:', err);
  process.exit(1);
});
