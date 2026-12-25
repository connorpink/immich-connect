import { Kysely, PostgresDialect } from 'kysely';
import { Migrator } from 'kysely/migration';
import pg from 'pg';
import { getConfig } from '../config.ts';
import { log } from '../log.ts';
import { migrations } from './migrations.ts';
import type { Database } from './schema.ts';

/** A connection to Connect's own database. Never Immich's. */
export type Db = Kysely<Database>;

/**
 * Postgres sends bigint as text, because it can exceed what a number holds. Counters here cannot.
 */
const INT8 = 20;
pg.types.setTypeParser(INT8, Number);

/** Opens a connection pool. The app uses `getDb`; tests open their own. */
export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', (error) => log.error('database connection lost', { reason: error.message }));
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

/** Brings the database up to date. Safe when several instances start at once: Kysely locks. */
export async function migrate(db: Db) {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  for (const result of results ?? []) {
    log.info('database migration', { name: result.migrationName, status: result.status });
  }
  if (error) throw error;
}

let instance: Db | undefined;
/** The shared connection, opened on first use so that building the app needs no database. */
export const getDb = () => (instance ??= createDb(getConfig().DATABASE_URL));
