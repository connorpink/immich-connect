import { json } from '@sveltejs/kit';
import { sql } from 'kysely';
import { getDb } from '#lib/server/db/index.ts';
import { getImmich } from '#lib/server/immich/index.ts';

const works = (check: Promise<unknown>) =>
  check.then(
    () => true,
    () => false,
  );

/** Can Connect do its job right now? */
export const GET = async () => {
  const [database, immich] = await Promise.all([
    works(sql`select 1`.execute(getDb())),
    works(getImmich()),
  ]);
  return json({ database, immich }, { status: database && immich ? 200 : 503 });
};
