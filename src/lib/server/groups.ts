import { randomUUID } from 'node:crypto';
import type { Transaction } from 'kysely';
import { MAX_GROUP_SIZE } from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import type { Database, Notice } from './db/schema.ts';
import { AppError, notFound } from './errors.ts';
import { publish } from './events.ts';
import type { Viewer } from './identity.ts';
import { revokeMessageMedia } from './media.ts';
import { lockConversation, memberIds, requireMember } from './membership.ts';
import { findPeople } from './people.ts';

type Trx = Transaction<Database>;

/** Creates a group run by the viewer. They can add only people Immich lets them see. */
export async function createGroup(
  db: Db,
  viewer: Viewer,
  input: { title: string; immichUserIds: string[] },
) {
  const people = await findPeople(db, viewer, input.immichUserIds);
  const id = await db.transaction().execute(async (trx) => {
    const group = await trx
      .insertInto('conversations')
      .values({ kind: 'group', title: input.title || null, owner_id: viewer.userId })
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('conversation_members')
      .values(
        [viewer.userId, ...people.map((person) => person.userId)].map((user_id) => ({
          conversation_id: group.id,
          user_id,
        })),
      )
      .execute();
    await addNotice(trx, viewer, group.id, 'created', input.title);
    return group.id;
  });
  await announce(db, id);
  return id;
}

/** Any member may rename the group. An empty title brings back the names of the members. */
export async function renameGroup(db: Db, viewer: Viewer, conversationId: string, title: string) {
  await changeGroup(db, viewer, conversationId, async (trx) => {
    await trx
      .updateTable('conversations')
      .set({ title: title || null })
      .where('id', '=', conversationId)
      .execute();
    await addNotice(trx, viewer, conversationId, 'renamed', title);
  });
  await announce(db, conversationId);
}

/** Any member may add people. New members see only what is sent from then on. */
export async function addMembers(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  immichUserIds: string[],
) {
  await requireGroup(db, viewer, conversationId);
  const people = await findPeople(db, viewer, immichUserIds);
  await changeGroup(db, viewer, conversationId, async (trx) => {
    const present = new Set(await memberIds(trx, conversationId));
    const added = people.filter((person) => !present.has(person.userId));
    if (added.length === 0) return;
    if (present.size + added.length > MAX_GROUP_SIZE)
      throw new AppError('invalid_request', `A group can have ${MAX_GROUP_SIZE} people at most`);
    const last = await trx
      .selectFrom('messages')
      .select((eb) => eb.fn.coalesce(eb.fn.max('seq'), eb.lit(0)).as('seq'))
      .where('conversation_id', '=', conversationId)
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('conversation_members')
      .values(
        added.map((person) => ({
          conversation_id: conversationId,
          user_id: person.userId,
          joined_seq: last.seq,
          last_read_seq: last.seq,
        })),
      )
      .execute();
    for (const person of added) await addNotice(trx, viewer, conversationId, 'added', person.name);
  });
  await announce(db, conversationId);
}

/** Leaving is always allowed. Removing someone else is up to the group's owner. */
export async function removeMember(db: Db, viewer: Viewer, conversationId: string, userId: string) {
  const leaving = userId === viewer.userId;
  const empty = await changeGroup(db, viewer, conversationId, async (trx, group) => {
    if (!leaving && group.owner_id !== viewer.userId)
      throw new AppError('forbidden', 'Only the person who runs this group can remove others');
    const removed = await trx
      .deleteFrom('conversation_members')
      .using('users')
      .whereRef('users.id', '=', 'conversation_members.user_id')
      .where('conversation_id', '=', conversationId)
      .where('user_id', '=', userId)
      .returning('users.display_name')
      .executeTakeFirst();
    if (!removed) throw notFound('Person');
    await addNotice(
      trx,
      viewer,
      conversationId,
      leaving ? 'left' : 'removed',
      leaving ? '' : removed.display_name,
    );
    if (!leaving || group.owner_id !== viewer.userId) return false;
    const next = await trx
      .selectFrom('conversation_members')
      .select('user_id')
      .where('conversation_id', '=', conversationId)
      .orderBy('joined_at')
      .orderBy('user_id')
      .executeTakeFirst();
    await trx
      .updateTable('conversations')
      .set({ owner_id: next?.user_id ?? null })
      .where('id', '=', conversationId)
      .execute();
    return !next;
  });
  if (empty) await revokeAll(db, conversationId);
  await announce(db, conversationId, [userId]);
}

/** Nobody can open an empty group again, so its share links should not stay in Immich. */
async function revokeAll(db: Db, conversationId: string) {
  const grants = await db
    .selectFrom('media_grants')
    .innerJoin('messages', 'messages.id', 'media_grants.message_id')
    .select('message_id')
    .where('messages.conversation_id', '=', conversationId)
    .where('status', '=', 'active')
    .execute();
  for (const grant of grants) await revokeMessageMedia(db, grant.message_id);
}

/** Like `requireMember`, and refuses direct chats, whose two members never change. */
async function requireGroup(db: Db | Trx, viewer: Viewer, conversationId: string) {
  const member = await requireMember(db, viewer, conversationId);
  if (member.kind !== 'group')
    throw new AppError('invalid_request', 'Only possible in a group. Create one instead.');
  return member;
}

/** Runs one change at a time per group, after checking that the viewer is a member. */
const changeGroup = <T>(
  db: Db,
  viewer: Viewer,
  conversationId: string,
  change: (trx: Trx, group: { owner_id: string | null }) => Promise<T>,
) =>
  db.transaction().execute(async (trx) => {
    await lockConversation(trx, conversationId);
    return change(trx, await requireGroup(trx, viewer, conversationId));
  });

/** Records a change as a line in the chat, so everyone can see who did what. */
async function addNotice(
  trx: Trx,
  viewer: Viewer,
  conversationId: string,
  notice: Notice,
  body: string,
) {
  const { created_at } = await trx
    .insertInto('messages')
    .values({
      id: randomUUID(),
      conversation_id: conversationId,
      sender_id: viewer.userId,
      client_id: randomUUID(),
      notice,
      body,
    })
    .returning('created_at')
    .executeTakeFirstOrThrow();
  await trx
    .updateTable('conversations')
    .set({ last_message_at: created_at })
    .where('id', '=', conversationId)
    .execute();
}

/** Also tells people who are no longer members, so the group disappears from their screen. */
const announce = async (db: Db, conversationId: string, former: string[] = []) =>
  publish(db, [...(await memberIds(db, conversationId)), ...former], {
    type: 'message',
    conversationId,
  });
