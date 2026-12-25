import { sql } from 'kysely';
import pg from 'pg';
import { z } from 'zod';
import { LiveEvent } from '#lib/contracts.ts';
import { getConfig } from './config.ts';
import type { Db } from './db/index.ts';
import { log } from './log.ts';

/**
 * Live updates travel through Postgres LISTEN/NOTIFY, so several app instances can run side by side.
 * Only IDs are sent: the receiving browser fetches the content through the normal, checked API.
 */
const CHANNEL = 'connect_events';
const envelope = z.object({ userIds: z.array(z.uuid()), event: LiveEvent });

type Listener = (event: LiveEvent) => void;
const listeners = new Map<string, Set<Listener>>();

export async function publish(db: Db, userIds: string[], event: LiveEvent) {
  await sql`select pg_notify(${CHANNEL}, ${JSON.stringify({ userIds, event })})`.execute(db);
}

export function subscribe(userId: string, listener: Listener): () => void {
  const mine = listeners.get(userId) ?? new Set();
  listeners.set(userId, mine.add(listener));
  return () => {
    mine.delete(listener);
    if (mine.size === 0) listeners.delete(userId);
  };
}

function deliver(payload: string | undefined) {
  const { userIds, event } = envelope.parse(JSON.parse(payload ?? ''));
  for (const userId of userIds) for (const listener of listeners.get(userId) ?? []) listener(event);
}

let started = false;
export async function startEvents() {
  if (started) return;
  started = true;
  await connect();
}

async function connect() {
  const client = new pg.Client({ connectionString: getConfig().DATABASE_URL, keepAlive: true });
  let retrying = false;
  const retry = () => {
    if (retrying) return;
    retrying = true;
    log.warn('live updates disconnected, retrying');
    client.end().catch(() => {});
    setTimeout(() => void connect(), 2000);
  };
  client.on('error', retry);
  client.on('end', retry);
  client.on('notification', ({ payload }) => {
    try {
      deliver(payload);
    } catch {
      log.warn('ignored a malformed live update');
    }
  });
  try {
    await client.connect();
    await client.query(`listen ${CHANNEL}`);
  } catch {
    retry();
  }
}
