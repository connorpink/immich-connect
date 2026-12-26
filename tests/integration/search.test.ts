/** Finding messages and photos again, and only those that this person may see. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Message, SharedPhoto } from '../../src/lib/contracts.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, cat: TestPerson;
let chat: string, group: string;

beforeAll(async () => {
  [ann, ben, cat] = await Promise.all([
    createPerson('Ann', { photos: 3 }),
    createPerson('Ben', { photos: 1 }),
    createPerson('Cat'),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
  group = (await ann.client.post('/groups', { title: 'Trip', immichUserIds: [ben.immichId] })).id;
});
afterAll(() => Promise.all([ann, ben, cat].map((person) => person?.remove())));

const search = async (person: TestPerson, query: string, conversationId?: string) => {
  const { messages } = await person.client.post('/search', { query, conversationId });
  return (messages as Message[]).map(({ body }) => body);
};
const photosOf = async (person: TestPerson, id: string, after?: string) =>
  (await person.client.json(`/conversations/${id}/photos${after ? `?after=${after}` : ''}`)) as {
    photos: SharedPhoto[];
    next: string | null;
  };

it('finds messages with all words, in any order and case', async () => {
  await send(ann, chat, { body: 'Dinner at the Harbour on Friday' });
  await send(ben, chat, { body: 'Friday is fine' });
  await send(ann, group, { body: 'harbour tour' });
  expect(await search(ben, 'friday HARBOUR')).toEqual(['Dinner at the Harbour on Friday']);
  expect(await search(ben, 'bour')).toEqual(['Dinner at the Harbour on Friday', 'harbour tour']);
  expect(await search(ben, 'harbour', chat)).toEqual(['Dinner at the Harbour on Friday']);
  expect(await search(ben, 'harbour monday')).toEqual([]);
  await send(ann, chat, { body: 'Été à Montréal 🎄' });
  expect(await search(ben, 'ÉTÉ montréal')).toEqual(['Été à Montréal 🎄']);
  expect(await search(ben, '🎄')).toEqual(['Été à Montréal 🎄']);
});

it('takes special characters literally', async () => {
  await send(ann, chat, { body: 'It is 100% done' });
  await send(ann, chat, { body: 'It is 1000 done' });
  await send(ann, chat, { body: 'file_name' });
  await send(ann, chat, { body: 'fileXname' });
  await send(ann, chat, { body: 'C:\\temp' });
  expect(await search(ben, '100%')).toEqual(['It is 100% done']);
  expect(await search(ben, 'file_name')).toEqual(['file_name']);
  expect(await search(ben, 'C:\\temp')).toEqual(['C:\\temp']);
  expect(await search(ben, '%')).toEqual(['It is 100% done']);
  expect(await search(ben, `' or true --`)).toEqual([]);
});

it('finds nothing in the chats of others', async () => {
  await send(ann, chat, { body: 'Our secretplan' });
  expect(await search(cat, 'secretplan')).toEqual([]);
  expect(await cat.client.code('POST', '/search', { query: 'x', conversationId: chat })).toBe(404);
  expect(
    await cat.client.code('POST', '/search', { query: 'x', conversationId: randomUUID() }),
  ).toBe(404);
  expect(await cat.client.code('GET', `/conversations/${chat}/photos`)).toBe(404);
});

it('hides what was sent before someone joined, and everything after they left', async () => {
  await send(ann, group, { body: 'oldstory', assetIds: [ann.photos[0]!] });
  await ann.client.code('POST', `/conversations/${group}/members`, {
    immichUserIds: [cat.immichId],
  });
  const later = await send(ann, group, { body: 'newstory', assetIds: [ann.photos[1]!] });
  expect(await search(cat, 'story')).toEqual(['newstory']);
  expect(await search(cat, 'story', group)).toEqual(['newstory']);
  expect((await photosOf(cat, group)).photos.map(({ id }) => id)).toEqual([later.photos[0].id]);
  expect((await photosOf(ben, group)).photos).toHaveLength(2);
  // A cursor made up to reach further back changes nothing.
  expect((await photosOf(cat, group, `${later.seq}.0`)).photos).toEqual([]);

  const { id } = await cat.client.json('/me');
  await cat.client.code('DELETE', `/conversations/${group}/members/${id}`);
  expect(await search(cat, 'story')).toEqual([]);
  expect(await cat.client.code('GET', `/conversations/${group}/photos`)).toBe(404);
});

it('finds neither unsent messages nor lines about the group', async () => {
  const gone = await send(ann, chat, { body: 'regretted', assetIds: ann.photos });
  expect(await search(ben, 'regretted')).toEqual(['regretted']);
  await ann.client.code('DELETE', `/messages/${gone.id}`);
  expect(await search(ben, 'regretted')).toEqual([]);
  expect(await search(ann, 'Trip')).toEqual([]);
  const shown = (await photosOf(ben, chat)).photos.map(({ messageId }) => messageId);
  expect(shown).not.toContain(gone.id);
});

it('lists the photos of a chat, the latest message first', async () => {
  const [annId, benId] = [(await ann.client.json('/me')).id, (await ben.client.json('/me')).id];
  const first = await send(ann, chat, { assetIds: ann.photos.slice(0, 2), allowSave: true });
  await send(ann, chat, { body: 'Text only' });
  const second = await send(ben, chat, { assetIds: ben.photos });
  const page = await photosOf(ann, chat);
  expect(page).toEqual({
    photos: [
      ...[second].map((message) => ({
        ...message.photos[0],
        messageId: message.id,
        senderId: benId,
        canSave: false,
        sentAt: message.createdAt,
      })),
      ...first.photos.map((photo: object) => ({
        ...photo,
        messageId: first.id,
        senderId: annId,
        canSave: true,
        sentAt: first.createdAt,
      })),
    ],
    next: null,
  });
  expect(await media(ann, page.photos[0]!.id, 'thumbnail')).toBe(200);
  // Immich's own IDs stay with the owner.
  expect(ben.client.received).not.toContain(ann.photos[0]);
  // Continues in the middle of a message.
  const rest = await photosOf(ann, chat, `${first.seq}.0`);
  expect(rest.photos.map(({ id }) => id)).toEqual([first.photos[1].id]);
});

it('goes through long results page by page', async () => {
  const other = (await ann.client.post('/groups', { title: '', immichUserIds: [ben.immichId] })).id;
  // Two senders, because one may only send 60 messages a minute.
  for (let i = 0; i < 27; i++)
    await Promise.all(
      [ann, ben].map((who) => send(who, other, { body: `Pageturner ${who.name} ${i}` })),
    );
  const ask = (before?: number) =>
    ann.client.post('/search', { query: 'pageturner', conversationId: other, before });
  const first = await ask();
  expect(first.messages).toHaveLength(50);
  expect(first.hasMore).toBe(true);
  const second = await ask(first.messages[0].seq);
  expect(second.messages).toHaveLength(4);
  expect(second.hasMore).toBe(false);
  const all = [...second.messages, ...first.messages].map(({ seq }) => seq);
  expect(all).toEqual([...new Set(all)].sort((a, b) => a - b));

  // Jumping to an old result loads more than the usual page at once.
  const path = `/conversations/${other}/messages`;
  expect((await ann.client.json(path)).messages).toHaveLength(50);
  expect((await ann.client.json(`${path}?limit=500`)).messages.length).toBeGreaterThan(53);
  for (const limit of ['0', '501', 'all'])
    expect(await ann.client.status(`${path}?limit=${limit}`)).toBe(400);
});

it('refuses nonsense', async () => {
  for (const body of [
    {},
    { query: '' },
    { query: '   ' },
    { query: 'x'.repeat(201) },
    { query: ['x'] },
    { query: 'x', conversationId: 'nonsense' },
    { query: 'x', before: -1 },
  ])
    expect(await ann.client.code('POST', '/search', body)).toBe(400);
  for (const after of ['1', 'x.y', '1.2.3', "1.1'", '-1.0'])
    expect(await ann.client.status(`/conversations/${chat}/photos?after=${after}`)).toBe(400);
});

it('limits how often someone can search', async () => {
  const codes = await Promise.all(
    Array.from({ length: 130 }, () => cat.client.code('POST', '/search', { query: 'x' })),
  );
  expect(codes).toContain(429);
  expect(codes).toContain(200);
  expect(await ben.client.code('POST', '/search', { query: 'x' })).toBe(200);
});
