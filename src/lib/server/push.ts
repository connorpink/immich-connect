/**
 * Notifications through Web Push. They pass through servers of Apple, Google, Mozilla or Microsoft,
 * which cannot read them. They still say only who wrote, because they show on locked screens.
 */
import { generateRequestDetails, generateVAPIDKeys } from 'web-push';
import type { z } from 'zod';
import type { PushMessage, PushSubscriptionRequest } from '#lib/contracts.ts';
import { getConfig } from './config.ts';
import { open, seal } from './crypto.ts';
import type { Db } from './db/index.ts';
import { AppError } from './errors.ts';
import { viewerOfSession, type Viewer } from './identity.ts';
import { describeError, log } from './log.ts';

/** Someone who has the chat open reads the message within this time and gets no notification. */
const DELAY_MS = 3000;
const TIMEOUT_MS = 10_000;
/** Push services drop a notification that could not be delivered for this long. */
const KEEP_SECONDS = 86_400;
/** Names can be long, and push services accept about 4000 bytes in total. */
const MAX_TITLE = 120;

/** Created on first use. The private half is stored encrypted. */
export async function getPushKeys(db: Db): Promise<{ publicKey: string; privateKey: string }> {
  const key = getConfig().CONNECT_ENCRYPTION_KEY;
  const find = () => db.selectFrom('push_keys').selectAll().executeTakeFirst();
  let row = await find();
  if (row) {
    try {
      return {
        publicKey: row.public_key,
        privateKey: open(key, 'push-key', row.public_key, row.private_key),
      };
    } catch {
      // The encryption key was changed, which also ended every login and its registration.
      log.warn('the push key cannot be decrypted, creating a new one');
      await db.deleteFrom('push_keys').where('public_key', '=', row.public_key).execute();
      await db.deleteFrom('push_subscriptions').execute();
    }
  }
  const { publicKey, privateKey } = generateVAPIDKeys();
  await db
    .insertInto('push_keys')
    .values({
      id: 1,
      public_key: publicKey,
      private_key: seal(key, 'push-key', publicKey, privateKey),
    })
    .onConflict((conflict) => conflict.doNothing())
    .execute();
  // Another instance may have been first.
  row = (await find())!;
  return {
    publicKey: row.public_key,
    privateKey: open(key, 'push-key', row.public_key, row.private_key),
  };
}

/**
 * Whether this is a known push service. The browser chooses the address and this server then calls
 * it, so without this check anyone could make the server call machines on its own network.
 */
export function isPushService(endpoint: string, hosts = getConfig().PUSH_HOSTS): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, host, username, password } = new URL(endpoint);
  if (protocol !== 'https:' || username || password) return false;
  return hosts.some((known) => host === known || host.endsWith(`.${known}`));
}

/** Remembers where to send notifications for this login. Replaces what was there. */
export async function subscribeDevice(
  db: Db,
  viewer: Viewer,
  { endpoint, keys }: z.infer<typeof PushSubscriptionRequest>,
) {
  if (!isPushService(endpoint)) {
    log.warn('refused an unknown push service', { host: new URL(endpoint).host });
    throw new AppError('invalid_request', 'This browser uses a push service that is not allowed');
  }
  const values = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  await db.transaction().execute(async (trx) => {
    // The same browser under an earlier login. That person must not get notifications here anymore.
    await trx
      .deleteFrom('push_subscriptions')
      .where('endpoint', '=', endpoint)
      .where('session_id', '<>', viewer.sessionId)
      .execute();
    await trx
      .insertInto('push_subscriptions')
      .values({ session_id: viewer.sessionId, ...values })
      .onConflict((conflict) => conflict.column('session_id').doUpdateSet(values))
      .execute();
  });
}

/** Stops notifications for this login. */
export const unsubscribeDevice = (db: Db, viewer: Viewer) =>
  db.deleteFrom('push_subscriptions').where('session_id', '=', viewer.sessionId).execute();

/** Tells the other members about a new message, unless they read it right away. Never throws. */
export function notifyLater(db: Db, messageId: string) {
  setTimeout(() => {
    notify(db, messageId).catch((error) =>
      log.error('could not send notifications', { reason: describeError(error) }),
    );
  }, DELAY_MS);
}

/** Everything is looked up now, not when the message was sent: people may have left or logged out. */
async function notify(db: Db, messageId: string) {
  const devices = await db
    .selectFrom('messages')
    .innerJoin('conversations', 'conversations.id', 'messages.conversation_id')
    .innerJoin('users as sender', 'sender.id', 'messages.sender_id')
    .innerJoin('conversation_members as member', 'member.conversation_id', 'conversations.id')
    .innerJoin('sessions', 'sessions.user_id', 'member.user_id')
    .innerJoin('push_subscriptions', 'push_subscriptions.session_id', 'sessions.id')
    .selectAll('push_subscriptions')
    .select([
      'conversations.id as conversation_id',
      'conversations.kind',
      'conversations.title',
      'sender.display_name',
      'member.user_id',
    ])
    .where('messages.id', '=', messageId)
    .where('messages.deleted_at', 'is', null)
    .whereRef('member.user_id', '<>', 'messages.sender_id')
    .whereRef('member.last_read_seq', '<', 'messages.seq')
    .whereRef('member.joined_seq', '<', 'messages.seq')
    .where('member.muted', '=', false)
    .where('sessions.expires_at', '>', new Date())
    .execute();
  if (devices.length === 0) return;
  const keys = await getPushKeys(db);
  await Promise.all(
    devices.map(async (device) => {
      // Asks Immich, so that an ended login or a deleted user gets nothing.
      if (!(await viewerOfSession(db, device.session_id))) return;
      const group = device.title ? `in ${device.title}` : 'in a group';
      const title = `New message ${device.kind === 'group' ? group : `from ${device.display_name}`}`;
      await deliver(db, keys, device, {
        title: title.slice(0, MAX_TITLE),
        conversationId: device.conversation_id,
        unread: await countUnread(db, device.user_id),
      });
    }),
  );
}

/** Unread messages in all chats of this person that are not muted. */
async function countUnread(db: Db, userId: string): Promise<number> {
  const { count } = await db
    .selectFrom('conversation_members as me')
    .innerJoin('messages', 'messages.conversation_id', 'me.conversation_id')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('me.user_id', '=', userId)
    .where('me.muted', '=', false)
    .whereRef('messages.seq', '>', 'me.last_read_seq')
    .whereRef('messages.seq', '>', 'me.joined_seq')
    .where('messages.sender_id', '<>', userId)
    .where('messages.deleted_at', 'is', null)
    .where('messages.notice', 'is', null)
    .executeTakeFirstOrThrow();
  return count;
}

/** Encrypts one notification for one browser and hands it to its push service. */
async function deliver(
  db: Db,
  keys: { publicKey: string; privateKey: string },
  device: { session_id: string; endpoint: string; p256dh: string; auth: string },
  message: PushMessage,
) {
  const { host } = new URL(device.endpoint);
  // The list of allowed services may have changed since this browser registered.
  if (!isPushService(device.endpoint)) return;
  const { ORIGIN } = getConfig();
  try {
    const { headers, body } = generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(message),
      {
        TTL: KEEP_SECONDS,
        urgency: 'high',
        // Only the latest one per chat waits for a phone that is off.
        topic: message.conversationId.replaceAll('-', ''),
        // Push services want a way to contact whoever runs this server.
        vapidDetails: {
          subject: ORIGIN.startsWith('https:') ? ORIGIN : 'https://localhost',
          ...keys,
        },
      },
    );
    const response = await fetch(device.endpoint, {
      method: 'POST',
      headers: Object.entries(headers)
        .filter(([name]) => name !== 'Content-Length')
        .map(([name, value]): [string, string] => [name, String(value)]),
      body: new Uint8Array(body),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.body?.cancel();
    if (response.status === 404 || response.status === 410) {
      // The app was removed or notifications were turned off in the phone's settings.
      await db
        .deleteFrom('push_subscriptions')
        .where('session_id', '=', device.session_id)
        .where('endpoint', '=', device.endpoint)
        .execute();
    } else if (!response.ok)
      log.warn('a push service refused a notification', { host, status: response.status });
  } catch (error) {
    log.warn('could not reach a push service', { host, reason: describeError(error) });
  }
}
