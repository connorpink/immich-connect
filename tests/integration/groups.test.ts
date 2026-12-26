import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { Conversation, Message } from '../../src/lib/contracts.ts';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, cat: TestPerson, dan: TestPerson;
const ids = new Map<TestPerson, string>();
let group: string;

const members = (id: string) => `/conversations/${id}/members`;
const messagesOf = async (person: TestPerson, id = group): Promise<Message[]> =>
  (await person.client.json(`/conversations/${id}/messages`)).messages;
const find = async (person: TestPerson, id = group): Promise<Conversation | undefined> =>
  (await person.client.json('/conversations')).conversations.find((c: Conversation) => c.id === id);

beforeAll(async () => {
  [ann, ben, cat, dan] = await Promise.all([
    createPerson('Ann', { photos: 2 }),
    createPerson('Ben'),
    createPerson('Cat'),
    createPerson('Dan'),
  ]);
  for (const person of [ann, ben, cat, dan]) ids.set(person, (await person.client.json('/me')).id);
});
afterAll(() => Promise.all([ann, ben, cat, dan].map((person) => person?.remove())));

beforeEach(async () => {
  group = (
    await ann.client.post('/groups', {
      title: 'Trip',
      immichUserIds: [ben.immichId, cat.immichId],
    })
  ).id;
});

it('lets everyone in the group talk and see photos', async () => {
  await send(ben, group, { body: 'hi all' });
  const message = await send(ann, group, { assetIds: [ann.photos[0]!] });
  for (const person of [ann, ben, cat]) {
    expect((await messagesOf(person)).map((m) => [m.senderName, m.notice, m.body])).toEqual([
      ['Ann', 'created', 'Trip'],
      ['Ben', null, 'hi all'],
      ['Ann', null, ''],
    ]);
    expect(await media(person, message.photos[0].id)).toBe(200);
  }
  expect(await media(dan, message.photos[0].id)).toBe(404);
  // Lines such as "Ann created Trip" do not count as unread messages.
  expect((await find(cat))!.unreadCount).toBe(2);
});

it('shows new members only what is sent after they joined', async () => {
  const before = await send(ann, group, { body: 'before', assetIds: [ann.photos[0]!] });
  expect(await ben.client.code('POST', members(group), { immichUserIds: [dan.immichId] })).toBe(
    204,
  );
  expect((await messagesOf(dan)).map((m) => m.notice)).toEqual(['added']);
  expect((await find(dan))!.unreadCount).toBe(0);
  expect(await media(dan, before.photos[0].id)).toBe(404);
  expect(await dan.client.code('GET', `/messages/${before.id}/photos`)).toBe(404);
  expect(await dan.client.code('POST', `/media/${before.id}/save`, {})).toBe(404);

  const after = await send(ann, group, { body: 'after', assetIds: [ann.photos[1]!] });
  expect(await media(dan, after.photos[0].id)).toBe(200);
  expect((await messagesOf(dan)).at(-1)!.body).toBe('after');
  // Asking for older pages does not get around it.
  const { messages } = await dan.client.json(
    `/conversations/${group}/messages?before=${before.seq + 1}`,
  );
  expect(messages).toEqual([]);
});

it('ends access for someone who is removed', async () => {
  const message = await send(ann, group, { assetIds: [ann.photos[0]!] });
  expect(await media(cat, message.photos[0].id)).toBe(200);
  expect(await ann.client.code('DELETE', `${members(group)}/${ids.get(cat)}`)).toBe(204);
  expect(await media(cat, message.photos[0].id)).toBe(404);
  expect(await cat.client.code('GET', `/conversations/${group}/messages`)).toBe(404);
  expect(await find(cat)).toBeUndefined();
  expect((await messagesOf(ben)).at(-1)).toMatchObject({ notice: 'removed', body: 'Cat' });

  // Coming back does not bring the old messages back.
  await ann.client.code('POST', members(group), { immichUserIds: [cat.immichId] });
  expect(await media(cat, message.photos[0].id)).toBe(404);
  expect(await messagesOf(cat)).toHaveLength(1);
});

it('lets only the owner remove others, and passes the group on', async () => {
  expect(await ben.client.code('DELETE', `${members(group)}/${ids.get(cat)}`)).toBe(403);
  expect(await ann.client.code('DELETE', `${members(group)}/${ids.get(ann)}`)).toBe(204);
  const { ownerId, members: left } = (await find(ben))!;
  expect(left.map((member) => member.name).sort()).toEqual(['Ben', 'Cat']);
  expect([ids.get(ben), ids.get(cat)]).toContain(ownerId);
  const [owner, other] = ownerId === ids.get(ben) ? [ben, cat] : [cat, ben];
  expect(await owner.client.code('DELETE', `${members(group)}/${ids.get(other)}`)).toBe(204);
});

it('deletes the share links once nobody is left', async () => {
  const links = async () =>
    (await sdk.getAllSharedLinks({}, raw(ann.immich.token))).map((link) => link.id);
  const before = await links();
  await send(ann, group, { assetIds: ann.photos });
  expect(await links()).toHaveLength(before.length + 1);
  for (const person of [ben, cat, ann])
    await person.client.code('DELETE', `${members(group)}/${ids.get(person)}`);
  expect((await links()).sort()).toEqual(before.sort());
});

it('can be renamed by any member', async () => {
  expect(await cat.client.code('PATCH', `/conversations/${group}`, { title: ' Beach ' })).toBe(204);
  expect((await find(ben))!.title).toBe('Beach');
  expect(await cat.client.code('PATCH', `/conversations/${group}`, { title: '' })).toBe(204);
  expect((await find(ben))!.title).toBeNull();
  const tooLong = { title: 'x'.repeat(81) };
  expect(await cat.client.code('PATCH', `/conversations/${group}`, tooLong)).toBe(400);
});

it('adds nobody when one of the people is unknown', async () => {
  const immichUserIds = [dan.immichId, crypto.randomUUID()];
  expect(await ann.client.code('POST', members(group), { immichUserIds })).toBe(404);
  expect((await find(ann))!.members).toHaveLength(3);
});

it('ignores people who are already in it, also when added twice at once', async () => {
  const add = () => ben.client.code('POST', members(group), { immichUserIds: [dan.immichId] });
  expect(await Promise.all([add(), add(), add()])).toEqual([204, 204, 204]);
  expect((await find(ann))!.members).toHaveLength(4);
  expect((await messagesOf(ann)).filter((m) => m.notice === 'added')).toHaveLength(1);
});

it('keeps direct chats direct', async () => {
  const { id } = await ann.client.post('/conversations', { immichUserId: ben.immichId });
  const add = { immichUserIds: [dan.immichId] };
  expect(await ann.client.code('POST', members(id), add)).toBe(400);
  expect(await ann.client.code('PATCH', `/conversations/${id}`, { title: 'x' })).toBe(400);
  expect(await ann.client.code('DELETE', `${members(id)}/${ids.get(ann)}`)).toBe(400);
});

it('does not let anyone unsend a line about the group', async () => {
  const [created] = await messagesOf(ann);
  expect(await ann.client.code('DELETE', `/messages/${created!.id}`)).toBe(404);
});

it('never shows a message sent by someone after they were removed', async () => {
  const flood = Array.from({ length: 12 }, (_, i) =>
    send(cat, group, { body: `${i}` }).then(
      () => true,
      () => false,
    ),
  );
  const removal = ann.client.code('DELETE', `${members(group)}/${ids.get(cat)}`);
  await Promise.all([...flood, removal]);
  const messages = await messagesOf(ann);
  const removedAt = messages.findIndex((m) => m.notice === 'removed');
  expect(removedAt).toBeGreaterThan(-1);
  expect(messages.slice(removedAt + 1)).toEqual([]);
});

it('limits how often one person can change groups', async () => {
  const [ann, ben] = await Promise.all([createPerson('Ann'), createPerson('Ben')]);
  const { id } = await ann.client.post('/groups', { title: 'A', immichUserIds: [ben.immichId] });
  const rename = (person: TestPerson, title: string) =>
    person.client.code('PATCH', `/conversations/${id}`, { title });
  const answers = [];
  for (let i = 0; i < 60; i++) answers.push(await rename(ann, `Name ${i}`));
  expect(new Set(answers.slice(0, 59))).toEqual(new Set([204]));
  expect(answers[59]).toBe(429);
  expect(await rename(ben, 'B')).toBe(204);
  await Promise.all([ann.remove(), ben.remove()]);
});
