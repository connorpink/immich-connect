import { randomUUID } from 'node:crypto';
import { sql, type Selectable } from 'kysely';
import {
  PHOTOS_IN_CHAT,
  type Conversation,
  type Message,
  type MessagePhoto,
  type Person,
  type SendMessageRequest,
} from '#lib/contracts.ts';
import type { Database } from './db/schema.ts';
import type { Db } from './db/index.ts';
import { AppError, notFound } from './errors.ts';
import { publish } from './events.ts';
import { upsertUser, type Viewer } from './identity.ts';
import { getImmich } from './immich/index.ts';
import { describeError, log } from './log.ts';
import { requireOwnAssets, revokeMessageMedia, sealSecret, sharedLinks } from './media.ts';
import { removeFromOutbox } from './outbox.ts';

const PAGE_SIZE = 50;
const GALLERY_PAGE_SIZE = 100;

/** Every operation on a conversation goes through this check. */
export async function requireMember(db: Db, viewer: Viewer, conversationId: string) {
  const member = await db
    .selectFrom('conversation_members')
    .select('user_id')
    .where('conversation_id', '=', conversationId)
    .where('user_id', '=', viewer.userId)
    .executeTakeFirst();
  if (!member) throw notFound('Conversation');
}

const memberIds = async (db: Db, conversationId: string) =>
  (
    await db
      .selectFrom('conversation_members')
      .select('user_id')
      .where('conversation_id', '=', conversationId)
      .execute()
  ).map((member) => member.user_id);

/** Everyone Immich lets this user see, except themselves. */
export async function listPeople(viewer: Viewer): Promise<Person[]> {
  const users = await (await getImmich()).listVisibleUsers(viewer.immichToken);
  return users
    .filter((user) => user.id !== viewer.immichUserId)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** True for people the viewer can discover or already talks to. Guards profile pictures. */
export async function mayViewPerson(db: Db, viewer: Viewer, immichUserId: string) {
  if (immichUserId === viewer.immichUserId) return true;
  const shared = await db
    .selectFrom('identities')
    .innerJoin('conversation_members as them', 'them.user_id', 'identities.user_id')
    .innerJoin('conversation_members as me', 'me.conversation_id', 'them.conversation_id')
    .select('identities.user_id')
    .where('identities.external_id', '=', immichUserId)
    .where('me.user_id', '=', viewer.userId)
    .executeTakeFirst();
  if (shared) return true;
  return (await listPeople(viewer)).some((person) => person.id === immichUserId);
}

export async function startDirectConversation(db: Db, viewer: Viewer, immichUserId: string) {
  const person = (await listPeople(viewer)).find((candidate) => candidate.id === immichUserId);
  if (!person) throw notFound('Person');
  const otherId = await upsertUser(db, person);
  const directKey = [viewer.userId, otherId].sort().join(':');
  return db.transaction().execute(async (trx) => {
    const created = await trx
      .insertInto('conversations')
      .values({ kind: 'direct', direct_key: directKey })
      .onConflict((conflict) => conflict.column('direct_key').doNothing())
      .returning('id')
      .executeTakeFirst();
    if (!created) {
      const existing = await trx
        .selectFrom('conversations')
        .select('id')
        .where('direct_key', '=', directKey)
        .executeTakeFirstOrThrow();
      return existing.id;
    }
    await trx
      .insertInto('conversation_members')
      .values([viewer.userId, otherId].map((user_id) => ({ conversation_id: created.id, user_id })))
      .execute();
    return created.id;
  });
}

export async function listConversations(db: Db, viewer: Viewer): Promise<Conversation[]> {
  const conversations = await db
    .selectFrom('conversations')
    .innerJoin('conversation_members as me', 'me.conversation_id', 'conversations.id')
    .select((eb) => [
      'conversations.id',
      'conversations.kind',
      eb
        .selectFrom('messages')
        .select('messages.id')
        .whereRef('messages.conversation_id', '=', 'conversations.id')
        .orderBy('messages.seq', 'desc')
        .limit(1)
        .as('last_message_id'),
      eb
        .selectFrom('messages')
        .select((sub) => sub.fn.countAll<number>().as('count'))
        .whereRef('messages.conversation_id', '=', 'conversations.id')
        .whereRef('messages.seq', '>', 'me.last_read_seq')
        .where('messages.sender_id', '<>', viewer.userId)
        .where('messages.deleted_at', 'is', null)
        .as('unread'),
    ])
    .where('me.user_id', '=', viewer.userId)
    .orderBy(sql`coalesce(conversations.last_message_at, conversations.created_at)`, 'desc')
    .execute();
  if (conversations.length === 0) return [];

  const members = await db
    .selectFrom('conversation_members as member')
    .innerJoin('users', 'users.id', 'member.user_id')
    .innerJoin('identities', 'identities.user_id', 'users.id')
    .select([
      'member.conversation_id',
      'member.last_read_seq',
      'users.id',
      'users.display_name',
      'identities.external_id',
    ])
    .where(
      'member.conversation_id',
      'in',
      conversations.map((c) => c.id),
    )
    .execute();
  const lastIds = conversations.flatMap((c) => (c.last_message_id ? [c.last_message_id] : []));
  const lastMessages = await loadMessages(db, lastIds);

  return conversations.map((conversation) => ({
    id: conversation.id,
    kind: conversation.kind,
    members: members
      .filter((member) => member.conversation_id === conversation.id)
      .map((member) => ({
        id: member.id,
        immichUserId: member.external_id,
        name: member.display_name,
        lastReadSeq: member.last_read_seq,
      })),
    lastMessage: lastMessages.find((m) => m.conversationId === conversation.id) ?? null,
    unreadCount: conversation.unread ?? 0,
  }));
}

/** Oldest first. Callers must have checked membership. */
async function loadMessages(db: Db, ids: string[]): Promise<Message[]> {
  if (ids.length === 0) return [];
  const [messages, photos, counts] = await Promise.all([
    db.selectFrom('messages').selectAll().where('id', 'in', ids).orderBy('seq').execute(),
    db
      .selectFrom('message_assets')
      .selectAll()
      .where('message_id', 'in', ids)
      .where('position', '<', PHOTOS_IN_CHAT)
      .orderBy('position')
      .execute(),
    db
      .selectFrom('message_assets')
      .select((eb) => ['message_id', eb.fn.countAll<number>().as('count')])
      .where('message_id', 'in', ids)
      .groupBy('message_id')
      .execute(),
  ]);
  return messages.map((message) => ({
    id: message.id,
    seq: message.seq,
    conversationId: message.conversation_id,
    senderId: message.sender_id,
    clientId: message.client_id,
    body: message.deleted_at ? '' : message.body,
    createdAt: message.created_at.toISOString(),
    unsent: message.deleted_at !== null,
    photos: message.deleted_at
      ? []
      : photos.filter((photo) => photo.message_id === message.id).map(toMessagePhoto),
    photoCount: message.deleted_at
      ? 0
      : (counts.find((row) => row.message_id === message.id)?.count ?? 0),
  }));
}

const toMessagePhoto = (photo: Selectable<Database['message_assets']>): MessagePhoto => ({
  id: photo.id,
  kind: photo.kind,
  width: photo.width,
  height: photo.height,
  durationMs: photo.duration_ms,
});

/** Everything shared in one message, in the order it was picked. */
export async function listMessagePhotos(db: Db, viewer: Viewer, messageId: string, after = -1) {
  const message = await db
    .selectFrom('messages')
    .select(['conversation_id', 'deleted_at'])
    .where('id', '=', messageId)
    .executeTakeFirst();
  if (!message) throw notFound('Message');
  await requireMember(db, viewer, message.conversation_id);
  if (message.deleted_at) return { photos: [], next: null };
  const rows = await db
    .selectFrom('message_assets')
    .selectAll()
    .where('message_id', '=', messageId)
    .where('position', '>', after)
    .orderBy('position')
    .limit(GALLERY_PAGE_SIZE + 1)
    .execute();
  const page = rows.slice(0, GALLERY_PAGE_SIZE);
  return {
    photos: page.map(toMessagePhoto),
    next: rows.length > GALLERY_PAGE_SIZE ? page.at(-1)!.position : null,
  };
}

export async function listMessages(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  beforeSeq?: number,
) {
  await requireMember(db, viewer, conversationId);
  const rows = await db
    .selectFrom('messages')
    .select('id')
    .where('conversation_id', '=', conversationId)
    .$if(beforeSeq !== undefined, (query) => query.where('seq', '<', beforeSeq!))
    .orderBy('seq', 'desc')
    .limit(PAGE_SIZE + 1)
    .execute();
  const ids = rows.slice(0, PAGE_SIZE).map((row) => row.id);
  return { messages: await loadMessages(db, ids), hasMore: rows.length > PAGE_SIZE };
}

export async function sendMessage(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  input: SendMessageRequest,
): Promise<Message> {
  await requireMember(db, viewer, conversationId);
  const repeated = await findByClientId(db, viewer, conversationId, input.clientId);
  if (repeated) return repeated;

  const assets = await requireOwnAssets(viewer, input.assetIds);
  const messageId = randomUUID();
  // The link is created first, because a message must never exist without working photos.
  const grant = assets.length ? await sharedLinks.grant(viewer, input.assetIds) : null;
  try {
    await db.transaction().execute(async (trx) => {
      // One send at a time per conversation. Otherwise a message with a lower number could appear
      // after a higher one was already marked as read.
      await trx
        .selectFrom('conversations')
        .select('id')
        .where('id', '=', conversationId)
        .forUpdate()
        .execute();
      const { seq, created_at } = await trx
        .insertInto('messages')
        .values({
          id: messageId,
          conversation_id: conversationId,
          sender_id: viewer.userId,
          client_id: input.clientId,
          body: input.body,
        })
        .returning(['seq', 'created_at'])
        .executeTakeFirstOrThrow();
      if (grant) {
        await trx
          .insertInto('message_assets')
          .values(
            assets.map((asset, position) => ({
              message_id: messageId,
              position,
              owner_id: viewer.userId,
              immich_asset_id: asset.id,
              kind: asset.kind,
              width: asset.width,
              height: asset.height,
              duration_ms: asset.durationMs === null ? null : Math.round(asset.durationMs),
            })),
          )
          .execute();
        await trx
          .insertInto('media_grants')
          .values({
            message_id: messageId,
            owner_id: viewer.userId,
            strategy: sharedLinks.name,
            external_id: grant.externalId,
            secret: sealSecret(messageId, grant.secret),
            status: 'active',
          })
          .execute();
      }
      await trx
        .updateTable('conversations')
        .set({ last_message_at: created_at })
        .where('id', '=', conversationId)
        .execute();
      await trx
        .updateTable('conversation_members')
        .set({ last_read_seq: seq })
        .where('conversation_id', '=', conversationId)
        .where('user_id', '=', viewer.userId)
        .execute();
    });
  } catch (error) {
    if (grant) await cleanUp(viewer, grant.externalId);
    // Two copies of the same request at once: the other one won.
    const winner = await findByClientId(db, viewer, conversationId, input.clientId);
    if (winner) return winner;
    throw error;
  }
  if (assets.length) await removeFromOutbox(db, viewer, input.assetIds);
  await publish(db, await memberIds(db, conversationId), { type: 'message', conversationId });
  return (await loadMessages(db, [messageId]))[0]!;
}

async function cleanUp(viewer: Viewer, externalId: string) {
  try {
    await sharedLinks.revoke(viewer.immichToken, externalId);
  } catch (error) {
    log.error('an unused share link was left in Immich', { reason: describeError(error) });
  }
}

async function findByClientId(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  clientId: string,
): Promise<Message | null> {
  const row = await db
    .selectFrom('messages')
    .select(['id', 'conversation_id'])
    .where('sender_id', '=', viewer.userId)
    .where('client_id', '=', clientId)
    .executeTakeFirst();
  if (!row) return null;
  if (row.conversation_id !== conversationId)
    throw new AppError('invalid_request', 'This client ID was already used');
  return (await loadMessages(db, [row.id]))[0] ?? null;
}

export async function unsendMessage(db: Db, viewer: Viewer, messageId: string) {
  const message = await db
    .updateTable('messages')
    .set({ deleted_at: new Date(), body: '' })
    .where('id', '=', messageId)
    .where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .returning('conversation_id')
    .executeTakeFirst();
  if (!message) throw notFound('Message');
  await revokeMessageMedia(db, messageId);
  const conversationId = message.conversation_id;
  await publish(db, await memberIds(db, conversationId), { type: 'message', conversationId });
}

export async function markRead(db: Db, viewer: Viewer, conversationId: string, seq: number) {
  await requireMember(db, viewer, conversationId);
  const updated = await db
    .updateTable('conversation_members')
    .set((eb) => ({
      last_read_seq: eb
        .selectFrom('messages')
        .select((sub) => sub.fn.coalesce(sub.fn.max('seq'), sub.lit(0)).as('seq'))
        .where('conversation_id', '=', conversationId)
        .where('seq', '<=', seq),
    }))
    .where('conversation_id', '=', conversationId)
    .where('user_id', '=', viewer.userId)
    .where('last_read_seq', '<', seq)
    .executeTakeFirst();
  if (updated.numUpdatedRows > 0n)
    await publish(db, await memberIds(db, conversationId), { type: 'read', conversationId });
}
