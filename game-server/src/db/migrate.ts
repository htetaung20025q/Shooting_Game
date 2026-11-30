import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseClient } from './pool.js';

interface MigrationVersionRow {
  readonly version: string;
}

/**
 * Applies pending `.sql` migrations inside transactional boundaries.
 * Records each applied filename in `schema_migrations` for idempotent re-runs.
 */
export async function runMigrations(
  db: DatabaseClient,
  migrationsDir: string
): Promise<readonly string[]> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version VARCHAR(64) PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
     );`
  );

  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const sqlFiles = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.sql'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const appliedResult = await db.query<MigrationVersionRow>(
    'SELECT version FROM schema_migrations ORDER BY version ASC;'
  );
  const appliedSet = new Set(appliedResult.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const fileName of sqlFiles) {
    if (appliedSet.has(fileName)) continue;
    const fullPath = path.join(migrationsDir, fileName);
    const sqlText = await readFile(fullPath, 'utf-8');
    await db.withTransaction(async (tx) => {
      await tx.query(sqlText);
      await tx.query(
        'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING;',
        [fileName]
      );
    });
    newlyApplied.push(fileName);
  }

  return newlyApplied;
}
