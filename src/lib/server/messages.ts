import { randomUUID } from 'node:crypto';
import type { Selectable } from 'kysely';
import {
  PHOTOS_IN_CHAT,
  type Message,
  type MessagePhoto,
  type SendMessageRequest,
} from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import type { Database } from './db/schema.ts';
import { AppError, notFound } from './errors.ts';
import { publish } from './events.ts';
import type { Viewer } from './identity.ts';
import { describeError, log } from './log.ts';
import {
  requireShareable,
  revokeMessageMedia,
  sealSecret,
  sharedLinks,
  type PhotoOwner,
} from './media.ts';
import { lockConversation, memberIds, requireMember } from './membership.ts';
import { removeFromOutbox } from './outbox.ts';
import { notifyLater } from './push.ts';

const PAGE_SIZE = 50;
const GALLERY_PAGE_SIZE = 100;

/** Oldest first. Callers must have checked membership. */
export async function loadMessages(db: Db, ids: string[]): Promise<Message[]> {
  if (ids.length === 0) return [];
  const [messages, photos, counts] = await Promise.all([
    db
      .selectFrom('messages')
      .innerJoin('users', 'users.id', 'messages.sender_id')
      .selectAll('messages')
      .select('users.display_name')
      .where('messages.id', 'in', ids)
      .orderBy('seq')
      .execute(),
    db
      .selectFrom('message_assets')
      .selectAll()
      .where('message_id', 'in', ids)
      .where('position', '<', PHOTOS_IN_CHAT)
      .orderBy('position')
      .execute(),
    db
      .selectFrom('message_assets')
      .innerJoin('messages', 'messages.id', 'message_assets.message_id')
      .select((eb) => [
        'message_id',
        eb.fn.countAll<number>().as('count'),
        eb.fn
          .countAll<number>()
          .filterWhereRef('message_assets.owner_id', '=', 'messages.sender_id')
          .as('from_sender'),
      ])
      .where('message_id', 'in', ids)
      .groupBy('message_id')
      .execute(),
  ]);
  return messages.map((message) => ({
    id: message.id,
    seq: message.seq,
    conversationId: message.conversation_id,
    senderId: message.sender_id,
    senderName: message.display_name,
    notice: message.notice,
    canSave: message.allow_save && !message.deleted_at,
    saveCount:
      message.allow_save && !message.deleted_at
        ? (counts.find((row) => row.message_id === message.id)?.from_sender ?? 0)
        : 0,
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

/** Leaves out the Immich ID, which recipients have no use for. */
const toMessagePhoto = (photo: Selectable<Database['message_assets']>): MessagePhoto => ({
  id: photo.id,
  ownerId: photo.owner_id,
  kind: photo.kind,
  width: photo.width,
  height: photo.height,
  durationMs: photo.duration_ms,
});

/** Everything shared in one message, in the order it was picked. */
export async function listMessagePhotos(db: Db, viewer: Viewer, messageId: string, after = -1) {
  const message = await db
    .selectFrom('messages')
    .select(['conversation_id', 'deleted_at', 'seq'])
    .where('id', '=', messageId)
    .executeTakeFirst();
  if (!message) throw notFound('Message');
  const { joined_seq } = await requireMember(db, viewer, message.conversation_id);
  if (message.seq <= joined_seq) throw notFound('Message');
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

/** One page of messages, oldest first. `beforeSeq` asks for the page before that message. */
export async function listMessages(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  beforeSeq?: number,
) {
  const { joined_seq } = await requireMember(db, viewer, conversationId);
  const rows = await db
    .selectFrom('messages')
    .select('id')
    .where('conversation_id', '=', conversationId)
    .where('seq', '>', joined_seq)
    .$if(beforeSeq !== undefined, (query) => query.where('seq', '<', beforeSeq!))
    .orderBy('seq', 'desc')
    .limit(PAGE_SIZE + 1)
    .execute();
  const ids = rows.slice(0, PAGE_SIZE).map((row) => row.id);
  return { messages: await loadMessages(db, ids), hasMore: rows.length > PAGE_SIZE };
}

/**
 * Checks everything, creates the share link, then stores the message. Sending the same `clientId`
 * again returns the first message, so clients can safely retry.
 */
export async function sendMessage(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  input: SendMessageRequest,
): Promise<Message> {
  const { kind } = await requireMember(db, viewer, conversationId);
  const repeated = await findByClientId(db, viewer, conversationId, input.clientId);
  if (repeated) return repeated;

  const other =
    kind === 'direct' && input.assetIds.length
      ? await otherPerson(db, viewer, conversationId)
      : null;
  const assets = await requireShareable(viewer, other, input.assetIds);
  const own = assets.filter((asset) => asset.ownerUserId === viewer.userId).map(({ id }) => id);
  const messageId = randomUUID();
  // The link is created first, because a message must never exist without working photos.
  const grant = own.length ? await sharedLinks.grant(viewer, own, input.allowSave) : null;
  try {
    await db.transaction().execute(async (trx) => {
      await lockConversation(trx, conversationId);
      await requireMember(trx, viewer, conversationId);
      const { seq, created_at } = await trx
        .insertInto('messages')
        .values({
          id: messageId,
          conversation_id: conversationId,
          sender_id: viewer.userId,
          client_id: input.clientId,
          body: input.body,
          allow_save: input.allowSave && own.length > 0,
        })
        .returning(['seq', 'created_at'])
        .executeTakeFirstOrThrow();
      if (assets.length)
        await trx
          .insertInto('message_assets')
          .values(
            assets.map((asset, position) => ({
              message_id: messageId,
              position,
              owner_id: asset.ownerUserId,
              immich_asset_id: asset.id,
              kind: asset.kind,
              width: asset.width,
              height: asset.height,
              duration_ms: asset.durationMs === null ? null : Math.round(asset.durationMs),
            })),
          )
          .execute();
      if (grant)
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
  notifyLater(db, messageId);
  if (assets.length) await removeFromOutbox(db, viewer, input.assetIds);
  await publish(db, await memberIds(db, conversationId), { type: 'message', conversationId });
  return (await loadMessages(db, [messageId]))[0]!;
}

/** The other person in a direct chat. */
async function otherPerson(
  db: Db,
  viewer: Viewer,
  conversationId: string,
): Promise<PhotoOwner | null> {
  const other = await db
    .selectFrom('conversation_members as member')
    .innerJoin('identities', 'identities.user_id', 'member.user_id')
    .select(['member.user_id', 'identities.external_id'])
    .where('member.conversation_id', '=', conversationId)
    .where('member.user_id', '<>', viewer.userId)
    .executeTakeFirst();
  return other ? { userId: other.user_id, immichUserId: other.external_id } : null;
}

/** Removes a link whose message could not be stored. */
async function cleanUp(viewer: Viewer, externalId: string) {
  try {
    await sharedLinks.revoke(viewer.immichToken, externalId);
  } catch (error) {
    log.error('an unused share link was left in Immich', { reason: describeError(error) });
  }
}

/** A message this viewer already sent with the same client ID. */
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

/** Erases the text and stops access to the photos. Only the sender can do this. */
export async function unsendMessage(db: Db, viewer: Viewer, messageId: string) {
  const message = await db
    .updateTable('messages')
    .set({ deleted_at: new Date(), body: '' })
    .where('id', '=', messageId)
    .where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .returning('conversation_id')
    .executeTakeFirst();
  if (!message) throw notFound('Message');
  await revokeMessageMedia(db, messageId);
  const conversationId = message.conversation_id;
  await publish(db, await memberIds(db, conversationId), { type: 'message', conversationId });
}

/** Moves the read position forward, never back, and never past the last message. */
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
