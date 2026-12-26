import { sql } from 'kysely';
import type { Conversation } from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import type { Viewer } from './identity.ts';
import { requireMember } from './membership.ts';
import { loadMessages } from './messages.ts';
import { findPeople } from './people.ts';

/**
 * Returns the one direct chat of these two people, creating it if needed. `direct_key` is unique,
 * so two requests at the same moment still end up in the same chat.
 */
export async function startDirectConversation(db: Db, viewer: Viewer, immichUserId: string) {
  const [person] = await findPeople(db, viewer, [immichUserId]);
  const otherId = person!.userId;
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

/**
 * Everything for the chat list in a fixed number of queries. Counts and last messages start at the
 * point where this viewer joined.
 */
export async function listConversations(db: Db, viewer: Viewer): Promise<Conversation[]> {
  const conversations = await db
    .selectFrom('conversations')
    .innerJoin('conversation_members as me', 'me.conversation_id', 'conversations.id')
    .select((eb) => [
      'conversations.id',
      'conversations.kind',
      'conversations.title',
      'conversations.owner_id',
      'me.muted',
      eb
        .selectFrom('messages')
        .select('messages.id')
        .whereRef('messages.conversation_id', '=', 'conversations.id')
        .whereRef('messages.seq', '>', 'me.joined_seq')
        .orderBy('messages.seq', 'desc')
        .limit(1)
        .as('last_message_id'),
      eb
        .selectFrom('messages')
        .select((sub) => sub.fn.countAll<number>().as('count'))
        .whereRef('messages.conversation_id', '=', 'conversations.id')
        .whereRef('messages.seq', '>', 'me.joined_seq')
        .whereRef('messages.seq', '>', 'me.last_read_seq')
        .where('messages.sender_id', '<>', viewer.userId)
        .where('messages.deleted_at', 'is', null)
        .where('messages.notice', 'is', null)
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
  const lastMessages = await loadMessages(db, viewer, lastIds);

  return conversations.map((conversation) => ({
    id: conversation.id,
    kind: conversation.kind,
    title: conversation.title,
    ownerId: conversation.owner_id,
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
    muted: conversation.muted,
  }));
}

/** Turns notifications about one chat off or on, for this person on all devices. */
export async function setMuted(db: Db, viewer: Viewer, conversationId: string, muted: boolean) {
  await requireMember(db, viewer, conversationId);
  await db
    .updateTable('conversation_members')
    .set({ muted })
    .where('conversation_id', '=', conversationId)
    .where('user_id', '=', viewer.userId)
    .execute();
}
