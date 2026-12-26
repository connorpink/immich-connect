import { sql } from 'kysely';
import { Migrator } from 'kysely/migration';
import { expect, it } from 'vitest';
import { createDb } from '../../src/lib/server/db/index.ts';
import { migrations } from '../../src/lib/server/db/migrations.ts';
import { createDatabase } from './instance.ts';

it('upgrades a database that has data in it', async () => {
  const database = await createDatabase();
  const db = createDb(database.url);
  const migrator = new Migrator({ db, provider: { getMigrations: async () => migrations } });
  try {
    expect((await migrator.migrateTo('0001_initial')).error).toBeUndefined();
    await sql`
      with person as (insert into users (display_name) values ('Ann') returning id),
      chat as (insert into conversations (kind, direct_key) values ('direct', 'a:b') returning id),
      member as (insert into conversation_members (conversation_id, user_id, last_read_seq)
        select chat.id, person.id, 1 from chat, person)
      insert into messages (id, conversation_id, sender_id, client_id, body)
        select gen_random_uuid(), chat.id, person.id, gen_random_uuid(), 'old' from chat, person
    `.execute(db);
    await sql`
      insert into sessions (id, token_hash, user_id, immich_token, expires_at)
        select gen_random_uuid(), 'hash', id, 'token', now() from users
    `.execute(db);
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    const { rows } = await sql`
      select body, notice, allow_save, reply_to, reply_photo, edited_at, muted, joined_seq, last_read_seq, kind, title
      from messages join conversation_members using (conversation_id)
      join conversations on conversations.id = conversation_id
    `.execute(db);
    expect(rows).toEqual([
      {
        body: 'old',
        notice: null,
        // Links made before this version do not allow downloads.
        allow_save: false,
        reply_to: null,
        reply_photo: null,
        edited_at: null,
        joined_seq: 0,
        muted: false,
        last_read_seq: 1,
        kind: 'direct',
        title: null,
      },
    ]);
    expect((await sql`select device from sessions`.execute(db)).rows).toEqual([{ device: null }]);
  } finally {
    await db.destroy();
    await database.drop();
  }
});
