import { randomUUID } from 'node:crypto';
import type { Device } from '#lib/contracts.ts';
import { getConfig } from './config.ts';
import { open, randomToken, seal, sha256 } from './crypto.ts';
import type { Db } from './db/index.ts';
import { notFound } from './errors.ts';
import { ExpiringMap } from './expiring-map.ts';
import { getImmich, ImmichError, type ImmichSession, type ImmichUser } from './immich/index.ts';
import { describeError, log } from './log.ts';

/** The person making a request. Always comes from the session, never from the request itself. */
export interface Viewer {
  sessionId: string;
  userId: string;
  immichUserId: string;
  name: string;
  /** Never leaves the server. */
  immichToken: string;
}

const SESSION_DAYS = 30;
/** How long a revoked Immich session can keep working in Connect. */
const RECHECK_MS = 30_000;
const recentlyChecked = new ExpiringMap<true>(RECHECK_MS);

/**
 * Finds the Connect user behind an Immich account, or creates one. Also used for people who have
 * never logged in to Connect, so that they can be written to.
 */
export async function upsertUser(db: Db, user: ImmichUser): Promise<string> {
  return db.transaction().execute(async (trx) => {
    const find = () =>
      trx
        .selectFrom('identities')
        .select('user_id')
        .where('provider', '=', 'immich')
        .where('external_id', '=', user.id)
        .executeTakeFirst();
    const existing = await find();
    if (existing) {
      await trx
        .updateTable('users')
        .set({ display_name: user.name, updated_at: new Date() })
        .where('id', '=', existing.user_id)
        .where('display_name', '<>', user.name)
        .execute();
      return existing.user_id;
    }
    const { id } = await trx
      .insertInto('users')
      .values({ display_name: user.name })
      .returning('id')
      .executeTakeFirstOrThrow();
    const inserted = await trx
      .insertInto('identities')
      .values({ provider: 'immich', external_id: user.id, user_id: id })
      .onConflict((conflict) => conflict.doNothing())
      .returning('user_id')
      .executeTakeFirst();
    if (inserted) return id;
    // Someone else created the same person at the same moment.
    await trx.deleteFrom('users').where('id', '=', id).execute();
    return (await find())!.user_id;
  });
}

/** Returns the value for the browser's cookie. Only its hash is stored. */
export async function createSession(db: Db, immich: ImmichSession, device: string) {
  const userId = await upsertUser(db, immich.user);
  const id = randomUUID();
  const cookie = randomToken();
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await db.deleteFrom('sessions').where('expires_at', '<', new Date()).execute();
  await db
    .insertInto('sessions')
    .values({
      id,
      token_hash: sha256(cookie),
      user_id: userId,
      immich_token: seal(getConfig().CONNECT_ENCRYPTION_KEY, 'immich-session', id, immich.token),
      expires_at: expiresAt,
      device,
    })
    .execute();
  log.info('logged in', { userId });
  return { cookie, expiresAt, userId };
}

/** Finds the viewer behind a cookie. Null when it is unknown, expired or ended in Immich. */
export const authenticate = (db: Db, cookie: string, device: string) =>
  findViewer(db, 'token_hash', sha256(cookie), device);

/** The same for something done on behalf of a login while that person is away. */
export const viewerOfSession = (db: Db, sessionId: string) => findViewer(db, 'id', sessionId);

async function findViewer(
  db: Db,
  column: 'token_hash' | 'id',
  value: Buffer | string,
  device?: string,
): Promise<Viewer | null> {
  const row = await db
    .selectFrom('sessions')
    .innerJoin('users', 'users.id', 'sessions.user_id')
    .innerJoin('identities', 'identities.user_id', 'users.id')
    .select([
      'sessions.id',
      'sessions.user_id',
      'sessions.immich_token',
      'sessions.device',
      'users.display_name',
      'identities.external_id',
    ])
    .where(`sessions.${column}`, '=', value)
    .where('sessions.expires_at', '>', new Date())
    .where('identities.provider', '=', 'immich')
    .executeTakeFirst();
  if (!row) return null;
  // A login from before devices were stored.
  if (row.device === null && device)
    await db.updateTable('sessions').set({ device }).where('id', '=', row.id).execute();

  const viewer: Viewer = {
    sessionId: row.id,
    userId: row.user_id,
    immichUserId: row.external_id,
    name: row.display_name,
    immichToken: open(
      getConfig().CONNECT_ENCRYPTION_KEY,
      'immich-session',
      row.id,
      row.immich_token,
    ),
  };
  return (await revalidate(db, viewer)) ? viewer : null;
}

/**
 * Asks Immich whether the session still exists. When Immich cannot be reached the session is kept,
 * but anything that needs Immich fails anyway; text messages stay readable during an outage.
 */
export async function revalidate(db: Db, viewer: Viewer): Promise<boolean> {
  if (recentlyChecked.get(viewer.sessionId)) return true;
  try {
    const user = await (await getImmich()).getMe(viewer.immichToken);
    if (user.id !== viewer.immichUserId) throw new ImmichError('unauthorized', 'account changed');
    if (user.name !== viewer.name) await upsertUser(db, user);
    viewer.name = user.name;
    const { numUpdatedRows } = await db
      .updateTable('sessions')
      .set({ last_seen_at: new Date() })
      .where('id', '=', viewer.sessionId)
      .executeTakeFirst();
    // Signed out from another device. An open live connection finds out here.
    if (numUpdatedRows === 0n) return false;
  } catch (error) {
    if (error instanceof ImmichError && error.reason === 'unauthorized') {
      await deleteSession(db, viewer.sessionId);
      log.info('session ended because Immich no longer accepts it', { userId: viewer.userId });
      return false;
    }
    log.warn('could not check a session with Immich', { reason: describeError(error) });
  }
  recentlyChecked.set(viewer.sessionId, true);
  return true;
}

async function deleteSession(db: Db, sessionId: string) {
  recentlyChecked.delete(sessionId);
  await db.deleteFrom('sessions').where('id', '=', sessionId).execute();
}

/** Logs out here and in Immich. Works even when Immich cannot be reached. */
export async function endSession(db: Db, viewer: Pick<Viewer, 'sessionId' | 'immichToken'>) {
  await deleteSession(db, viewer.sessionId);
  try {
    await (await getImmich()).logout(viewer.immichToken);
  } catch (error) {
    log.warn('could not end the Immich session', { reason: describeError(error) });
  }
}

/** Every login of this person, this one first and then the most recently used. */
export async function listDevices(db: Db, viewer: Viewer): Promise<Device[]> {
  const rows = await db
    .selectFrom('sessions')
    .leftJoin('push_subscriptions', 'push_subscriptions.session_id', 'sessions.id')
    .select([
      'sessions.id',
      'sessions.device',
      'sessions.created_at',
      'sessions.last_seen_at',
      'push_subscriptions.session_id as notified',
    ])
    .where('sessions.user_id', '=', viewer.userId)
    .where('sessions.expires_at', '>', new Date())
    .orderBy('sessions.last_seen_at', 'desc')
    .execute();
  return rows
    .map((row) => ({
      id: row.id,
      name: row.device ?? 'Unknown device',
      current: row.id === viewer.sessionId,
      signedInAt: row.created_at.toISOString(),
      lastSeenAt: row.last_seen_at.toISOString(),
      notifications: row.notified !== null,
    }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/** Logs out one of this person's devices, here and in Immich. Also ends its notifications. */
export async function signOutDevice(db: Db, viewer: Viewer, sessionId: string) {
  const session = await db
    .selectFrom('sessions')
    .select(['id', 'immich_token'])
    .where('id', '=', sessionId)
    .where('user_id', '=', viewer.userId)
    .executeTakeFirst();
  if (!session) throw notFound('Device');
  const key = getConfig().CONNECT_ENCRYPTION_KEY;
  await endSession(db, {
    sessionId,
    immichToken: open(key, 'immich-session', sessionId, session.immich_token),
  });
  log.info('signed out from another device', { userId: viewer.userId });
}

/** Any live Immich session of this user, for checks that only the photo's owner can make. */
export async function findImmichToken(db: Db, userId: string): Promise<string | null> {
  const row = await db
    .selectFrom('sessions')
    .select(['id', 'immich_token'])
    .where('user_id', '=', userId)
    .where('expires_at', '>', new Date())
    .orderBy('last_seen_at', 'desc')
    .executeTakeFirst();
  if (!row) return null;
  return open(getConfig().CONNECT_ENCRYPTION_KEY, 'immich-session', row.id, row.immich_token);
}
