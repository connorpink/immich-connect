import type { Transaction } from 'kysely';
import type { Db } from './db/index.ts';
import type { Database } from './db/schema.ts';
import { notFound } from './errors.ts';
import type { Viewer } from './identity.ts';

/**
 * Every operation on a conversation goes through this check. `joined_seq` limits what a member sees:
 * nothing from before they were added.
 */
export async function requireMember(
  db: Db | Transaction<Database>,
  viewer: Viewer,
  conversationId: string,
) {
  const member = await db
    .selectFrom('conversation_members')
    .innerJoin('conversations', 'conversations.id', 'conversation_members.conversation_id')
    .select(['joined_seq', 'conversations.kind', 'conversations.owner_id'])
    .where('conversation_id', '=', conversationId)
    .where('user_id', '=', viewer.userId)
    .executeTakeFirst();
  if (!member) throw notFound('Conversation');
  return member;
}

/** Everyone in a conversation. Does not check whether the viewer is one of them. */
export const memberIds = async (db: Db | Transaction<Database>, conversationId: string) =>
  (
    await db
      .selectFrom('conversation_members')
      .select('user_id')
      .where('conversation_id', '=', conversationId)
      .execute()
  ).map((member) => member.user_id);

/**
 * One change at a time per conversation. Without it, a message with a lower number could appear
 * after a higher one was already marked as read, or be sent by someone just removed.
 */
export const lockConversation = (trx: Transaction<Database>, conversationId: string) =>
  trx
    .selectFrom('conversations')
    .select('id')
    .where('id', '=', conversationId)
    .forUpdate()
    .execute();
