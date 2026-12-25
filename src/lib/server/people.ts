import type { Person } from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import { notFound } from './errors.ts';
import { upsertUser, type Viewer } from './identity.ts';
import { getImmich } from './immich/index.ts';

/** Everyone Immich lets this user see, except themselves. */
export async function listPeople(viewer: Viewer): Promise<Person[]> {
  const users = await (await getImmich()).listVisibleUsers(viewer.immichToken);
  return users
    .filter((user) => user.id !== viewer.immichUserId)
    .map(({ id, name }) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Turns Immich user IDs into Connect users. Fails unless the viewer may see every one of them. */
export async function findPeople(db: Db, viewer: Viewer, immichUserIds: string[]) {
  const visible = new Map((await listPeople(viewer)).map((person) => [person.id, person]));
  const found: { userId: string; name: string }[] = [];
  for (const id of new Set(immichUserIds)) {
    const person = visible.get(id);
    if (!person) throw notFound('Person');
    found.push({ userId: await upsertUser(db, person), name: person.name });
  }
  return found;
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
