import { Kysely, PostgresDialect } from 'kysely';
import { Migrator } from 'kysely/migration';
import pg from 'pg';
import { getConfig } from '../config.ts';
import { log } from '../log.ts';
import { migrations } from './migrations.ts';
import type { Database } from './schema.ts';

export type Db = Kysely<Database>;

const INT8 = 20;
pg.types.setTypeParser(INT8, Number);

export function createDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on('error', (error) => log.error('database connection lost', { reason: error.message }));
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

export async function migrate(db: Db) {
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  const { error, results } = await migrator.migrateToLatest();
  for (const result of results ?? []) {
    log.info('database migration', { name: result.migrationName, status: result.status });
  }
  if (error) throw error;
}

let instance: Db | undefined;
export const getDb = () => (instance ??= createDb(getConfig().DATABASE_URL));
