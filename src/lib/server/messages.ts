import { randomUUID } from 'node:crypto';
import type { Selectable, Transaction } from 'kysely';
import {
  MAX_QUOTE_LENGTH,
  PHOTOS_IN_CHAT,
  type Message,
  type MessagePhoto,
  type Quote,
  type ReactionEmoji,
  type SearchRequest,
  type SendMessageRequest,
  type SharedPhoto,
} from '#lib/contracts.ts';
import { searchWords } from '#lib/search.ts';
import type { Db } from './db/index.ts';
import type { Database } from './db/schema.ts';
import { AppError, notFound } from './errors.ts';
import { publish } from './events.ts';
import type { Viewer } from './identity.ts';
import { describeError, log } from './log.ts';
import {
  requireConverted,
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

/** Oldest first. Callers must have checked that this viewer may see these messages. */
export async function loadMessages(db: Db, viewer: Viewer, ids: string[]): Promise<Message[]> {
  if (ids.length === 0) return [];
  const [messages, photos, counts, quotes, reactions] = await Promise.all([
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
    loadQuotes(db, viewer, ids),
    db
      .selectFrom('message_reactions as reaction')
      .innerJoin('users', 'users.id', 'reaction.user_id')
      .select([
        'reaction.message_id',
        'reaction.user_id as userId',
        'reaction.emoji',
        'users.display_name as name',
      ])
      .where('reaction.message_id', 'in', ids)
      .orderBy('reaction.created_at')
      .orderBy('reaction.user_id')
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
    edited: message.edited_at !== null && !message.deleted_at,
    unsent: message.deleted_at !== null,
    photos: message.deleted_at
      ? []
      : photos.filter((photo) => photo.message_id === message.id).map(toMessagePhoto),
    photoCount: message.deleted_at
      ? 0
      : (counts.find((row) => row.message_id === message.id)?.count ?? 0),
    senderPhotoCount: message.deleted_at
      ? 0
      : (counts.find((row) => row.message_id === message.id)?.from_sender ?? 0),
    replyTo: message.deleted_at ? null : (quotes.get(message.id) ?? null),
    reactions: message.deleted_at
      ? []
      : reactions.filter((reaction) => reaction.message_id === message.id),
  }));
}

/**
 * The messages that these ones answer, by the ID of the answer. Leaves out what the viewer may not
 * see: in a group, someone added later can read a reply but not the older message in it.
 */
async function loadQuotes(db: Db, viewer: Viewer, ids: string[]): Promise<Map<string, Quote>> {
  const quoted = await db
    .selectFrom('messages as answer')
    .innerJoin('messages as quoted', 'quoted.id', 'answer.reply_to')
    .innerJoin('users', 'users.id', 'quoted.sender_id')
    .innerJoin('conversation_members as member', (join) =>
      join
        .onRef('member.conversation_id', '=', 'quoted.conversation_id')
        .on('member.user_id', '=', viewer.userId)
        .onRef('member.joined_seq', '<', 'quoted.seq'),
    )
    .select([
      'answer.id as answer_id',
      'answer.reply_photo',
      'quoted.id',
      'quoted.seq',
      'quoted.sender_id',
      'quoted.body',
      'quoted.deleted_at',
      'users.display_name',
    ])
    .where('answer.id', 'in', ids)
    .execute();
  if (quoted.length === 0) return new Map();
  const photos = await db
    .selectFrom('message_assets')
    .selectAll()
    .where(
      'message_id',
      'in',
      quoted.map(({ id }) => id),
    )
    .where((eb) =>
      eb.or([
        eb('position', '=', 0),
        eb('id', 'in', [...quoted.map(({ reply_photo }) => reply_photo), null]),
      ]),
    )
    .orderBy('position')
    .execute();
  return new Map(
    quoted.map((message) => {
      const chosen = photos.find(
        ({ id, message_id }) => id === message.reply_photo && message_id === message.id,
      );
      const photo = chosen ?? photos.find(({ message_id }) => message_id === message.id);
      const unsent = message.deleted_at !== null;
      return [
        message.answer_id,
        {
          id: message.id,
          seq: message.seq,
          senderId: message.sender_id,
          senderName: message.display_name,
          body: unsent ? '' : [...message.body].slice(0, MAX_QUOTE_LENGTH).join(''),
          photo: unsent || !photo ? null : toMessagePhoto(photo),
          photoIndex: unsent || !chosen ? null : chosen.position,
          unsent,
        },
      ];
    }),
  );
}

/** Every operation on an existing message starts here: the viewer must be able to see it. */
async function requireMessage(
  db: Db | Transaction<Database>,
  viewer: Viewer,
  messageId: string,
  conversationId?: string,
) {
  const message = await db
    .selectFrom('messages')
    .select(['conversation_id', 'deleted_at', 'notice', 'seq'])
    .where('id', '=', messageId)
    .$if(conversationId !== undefined, (query) =>
      query.where('conversation_id', '=', conversationId!),
    )
    .executeTakeFirst();
  if (!message) throw notFound('Message');
  const { joined_seq } = await requireMember(db, viewer, message.conversation_id);
  if (message.seq <= joined_seq) throw notFound('Message');
  return message;
}

/** One message, for apps that were told it changed. */
export async function getMessage(db: Db, viewer: Viewer, messageId: string): Promise<Message> {
  await requireMessage(db, viewer, messageId);
  return (await loadMessages(db, viewer, [messageId]))[0]!;
}

/** Sets this person's one reaction to a message, or takes it back. */
export async function react(
  db: Db,
  viewer: Viewer,
  messageId: string,
  emoji: ReactionEmoji | null,
): Promise<Message> {
  const { conversation_id: conversationId } = await requireMessage(db, viewer, messageId);
  await db.transaction().execute(async (trx) => {
    await lockConversation(trx, conversationId);
    // Checked again, because they may have been removed or the message unsent a moment ago.
    const message = await requireMessage(trx, viewer, messageId);
    if (message.deleted_at || message.notice)
      throw new AppError('invalid_request', 'You cannot react to this message');
    if (emoji === null)
      await trx
        .deleteFrom('message_reactions')
        .where('message_id', '=', messageId)
        .where('user_id', '=', viewer.userId)
        .execute();
    else
      await trx
        .insertInto('message_reactions')
        .values({ message_id: messageId, user_id: viewer.userId, emoji })
        .onConflict((conflict) =>
          conflict.columns(['message_id', 'user_id']).doUpdateSet({ emoji }),
        )
        .execute();
  });
  await publish(db, await memberIds(db, conversationId), {
    type: 'message',
    conversationId,
    messageId,
  });
  return (await loadMessages(db, viewer, [messageId]))[0]!;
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
  const message = await requireMessage(db, viewer, messageId);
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
  limit = PAGE_SIZE,
) {
  const { joined_seq } = await requireMember(db, viewer, conversationId);
  const rows = await db
    .selectFrom('messages')
    .select('id')
    .where('conversation_id', '=', conversationId)
    .where('seq', '>', joined_seq)
    .$if(beforeSeq !== undefined, (query) => query.where('seq', '<', beforeSeq!))
    .orderBy('seq', 'desc')
    .limit(limit + 1)
    .execute();
  const ids = rows.slice(0, limit).map((row) => row.id);
  return { messages: await loadMessages(db, viewer, ids), hasMore: rows.length > limit };
}

/**
 * The latest messages that contain all words, oldest first. Searches one chat or all of them, but
 * only what this viewer could also read there: not what is older than their membership.
 */
export async function searchMessages(
  db: Db,
  viewer: Viewer,
  { query, conversationId, before }: SearchRequest,
) {
  if (conversationId) await requireMember(db, viewer, conversationId);
  let matching = db
    .selectFrom('messages')
    .innerJoin('conversation_members as me', (join) =>
      join
        .onRef('me.conversation_id', '=', 'messages.conversation_id')
        .on('me.user_id', '=', viewer.userId)
        .onRef('me.joined_seq', '<', 'messages.seq'),
    )
    .select('messages.id')
    .where('messages.deleted_at', 'is', null)
    .where('messages.notice', 'is', null);
  if (conversationId) matching = matching.where('messages.conversation_id', '=', conversationId);
  if (before) matching = matching.where('messages.seq', '<', before);
  // These characters mean something else in a pattern.
  for (const word of searchWords(query))
    matching = matching.where('body', 'ilike', `%${word.replace(/[\\%_]/g, '\\$&')}%`);
  const rows = await matching
    .orderBy('messages.seq', 'desc')
    .limit(PAGE_SIZE + 1)
    .execute();
  const ids = rows.slice(0, PAGE_SIZE).map((row) => row.id);
  return { messages: await loadMessages(db, viewer, ids), hasMore: rows.length > PAGE_SIZE };
}

/**
 * Everything shared in a chat: the latest message first, and its photos in the order they were
 * picked. `after` is the `next` of the page before.
 */
export async function listSharedPhotos(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  after?: string,
): Promise<{ photos: SharedPhoto[]; next: string | null }> {
  const { joined_seq: joinedSeq } = await requireMember(db, viewer, conversationId);
  const [seq, position] = after?.split('.').map(Number) ?? [];
  const rows = await db
    .selectFrom('message_assets as photo')
    .innerJoin('messages', 'messages.id', 'photo.message_id')
    .selectAll('photo')
    .select(['messages.seq', 'messages.sender_id', 'messages.allow_save', 'messages.created_at'])
    .where('messages.conversation_id', '=', conversationId)
    .where('messages.seq', '>', joinedSeq)
    .where('messages.deleted_at', 'is', null)
    .where('photo.removed_at', 'is', null)
    .$if(seq !== undefined, (query) =>
      query.where((eb) =>
        eb.or([
          eb('messages.seq', '<', seq!),
          eb.and([eb('messages.seq', '=', seq!), eb('photo.position', '>', position!)]),
        ]),
      ),
    )
    .orderBy('messages.seq', 'desc')
    .orderBy('photo.position')
    .limit(GALLERY_PAGE_SIZE + 1)
    .execute();
  const page = rows.slice(0, GALLERY_PAGE_SIZE);
  const last = page.at(-1);
  return {
    photos: page.map((row) => ({
      ...toMessagePhoto(row),
      messageId: row.message_id,
      senderId: row.sender_id,
      canSave: row.allow_save,
      sentAt: row.created_at.toISOString(),
    })),
    next: last && rows.length > GALLERY_PAGE_SIZE ? `${last.seq}.${last.position}` : null,
  };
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
  const repeated = await findEarlierTry(db, viewer, conversationId, input);
  if (repeated) return repeated;

  if (input.replyTo) {
    const quoted = await requireMessage(db, viewer, input.replyTo, conversationId);
    if (quoted.deleted_at || quoted.notice)
      throw new AppError('invalid_request', 'The message you are replying to is gone');
    if (input.replyPhoto && !(await hasPhoto(db, input.replyTo, input.replyPhoto)))
      throw new AppError('invalid_request', 'That photo is not in the message');
  }
  const other =
    kind === 'direct' && input.assetIds.length
      ? await otherPerson(db, viewer, conversationId)
      : null;
  const assets = await requireShareable(viewer, other, input.assetIds);
  const own = assets.filter((asset) => asset.ownerUserId === viewer.userId).map(({ id }) => id);
  if (!input.allowSave) {
    const videos = assets.filter(({ id, kind }) => kind === 'video' && own.includes(id));
    await requireConverted(
      viewer,
      videos.map(({ id }) => id),
    );
  }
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
          reply_to: input.replyTo ?? null,
          reply_photo: input.replyPhoto ?? null,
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
    const winner = await findEarlierTry(db, viewer, conversationId, input);
    if (winner) return winner;
    throw error;
  }
  notifyLater(db, messageId);
  if (assets.length) await removeFromOutbox(db, viewer, input.assetIds);
  await publish(db, await memberIds(db, conversationId), { type: 'message', conversationId });
  return (await loadMessages(db, viewer, [messageId]))[0]!;
}

/** Whether a message contains this photo, or any. */
async function hasPhoto(db: Db, messageId: string, photoId?: string): Promise<boolean> {
  const row = await db
    .selectFrom('message_assets')
    .select('id')
    .where('message_id', '=', messageId)
    .$if(photoId !== undefined, (query) => query.where('id', '=', photoId!))
    .limit(1)
    .executeTakeFirst();
  return row !== undefined;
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

/**
 * The message an earlier try of the same send created, or null. A client that got no answer cannot
 * know whether its message arrived, so it sends again with the same `clientId`. If the content is
 * different by then, this says so: returning the old message would silently drop the change, and
 * overwriting it would let a delayed first try undo a later one.
 */
async function findEarlierTry(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  input: SendMessageRequest,
): Promise<Message | null> {
  const row = await db
    .selectFrom('messages')
    .select([
      'id',
      'conversation_id',
      'body',
      'allow_save',
      'reply_to',
      'reply_photo',
      'deleted_at',
    ])
    .where('sender_id', '=', viewer.userId)
    .where('client_id', '=', input.clientId)
    .executeTakeFirst();
  if (!row) return null;
  if (row.conversation_id !== conversationId)
    throw new AppError('invalid_request', 'This client ID was already used');
  const sent = (await loadMessages(db, viewer, [row.id]))[0];
  if (!sent) return null;

  const assets = await db
    .selectFrom('message_assets')
    .select(['immich_asset_id', 'owner_id'])
    .where('message_id', '=', row.id)
    .orderBy('position')
    .execute();
  const hasOwn = assets.some(({ owner_id }) => owner_id === viewer.userId);
  const onlyText =
    row.deleted_at === null &&
    assets.map((asset) => asset.immich_asset_id).join() === input.assetIds.join() &&
    row.allow_save === (input.allowSave && hasOwn) &&
    row.reply_to === (input.replyTo ?? null) &&
    // Null as well when that photo was unsent in the meantime.
    (row.reply_photo === null || row.reply_photo === input.replyPhoto);
  if (onlyText && row.body === input.body) return sent;
  throw new AppError(
    'already_sent',
    row.deleted_at
      ? 'This message was already sent, and then unsent. Send again to post it as a new one.'
      : 'An earlier version of this message was already sent. Unsend that one, or send again to post both.',
    { sent, onlyText },
  );
}

/** Replaces the text. Only the sender can do this. The old text is not kept. */
export async function editMessage(
  db: Db,
  viewer: Viewer,
  messageId: string,
  body: string,
): Promise<Message> {
  const { conversation_id: conversationId } = await requireMessage(db, viewer, messageId);
  if (!body && !(await hasPhoto(db, messageId)))
    throw new AppError('invalid_request', 'Write something, or unsend the message');
  const edited = await db
    .updateTable('messages')
    .set((eb) => ({
      body,
      // Saving without a change does not count.
      edited_at: eb.case().when('body', '=', body).then(eb.ref('edited_at')).else(new Date()).end(),
    }))
    .where('id', '=', messageId)
    .where('sender_id', '=', viewer.userId)
    .where('deleted_at', 'is', null)
    .where('notice', 'is', null)
    .executeTakeFirst();
  if (edited.numUpdatedRows === 0n) throw notFound('Message');
  await publish(db, await memberIds(db, conversationId), {
    type: 'message',
    conversationId,
    messageId,
  });
  return (await loadMessages(db, viewer, [messageId]))[0]!;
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
  await db.deleteFrom('message_reactions').where('message_id', '=', messageId).execute();
  const conversationId = message.conversation_id;
  await publish(db, await memberIds(db, conversationId), {
    type: 'message',
    conversationId,
    messageId,
  });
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
