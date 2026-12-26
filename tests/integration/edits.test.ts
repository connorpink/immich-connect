/** Changing sent messages, and answering one photo out of several. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPerson, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, cat: TestPerson;
let chat: string, group: string;

beforeAll(async () => {
  [ann, ben, cat] = await Promise.all([
    createPerson('Ann', { photos: 6 }),
    createPerson('Ben'),
    createPerson('Cat'),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
  group = (await ann.client.post('/groups', { title: 'All', immichUserIds: [ben.immichId] })).id;
});
afterAll(() => Promise.all([ann, ben, cat].map((person) => person?.remove())));

const edit = (person: TestPerson, id: string, body: unknown) =>
  person.client.json(`/messages/${id}`, { method: 'PATCH', json: { body } });
const tryEdit = (person: TestPerson, id: string, body: unknown) =>
  person.client.code('PATCH', `/messages/${id}`, { body });
const get = (person: TestPerson, id: string) => person.client.json(`/messages/${id}`);

it('changes the text everywhere it is shown', async () => {
  const message = await send(ann, chat, { body: 'Dinner at sevn' });
  expect(message.edited).toBe(false);
  const answer = await send(ben, chat, { body: 'Fine', replyTo: message.id });
  const changed = await edit(ann, message.id, '  Dinner at seven ');
  expect(changed).toEqual({ ...message, body: 'Dinner at seven', edited: true });
  expect(await get(ben, message.id)).toEqual(changed);
  expect((await get(ben, answer.id)).replyTo.body).toBe('Dinner at seven');
  const find = (query: string) => ben.client.post('/search', { query, conversationId: chat });
  expect((await find('seven')).messages).toHaveLength(1);
  expect((await find('sevn')).messages).toHaveLength(0);
  // The old text is gone for good, and the message is neither new nor unread again.
  expect(changed.seq).toBe(message.seq);
});

it('does not mark a message whose text stayed the same', async () => {
  const message = await send(ann, chat, { body: 'Same' });
  expect(await edit(ann, message.id, 'Same')).toEqual(message);
  await edit(ann, message.id, 'Other');
  expect((await edit(ann, message.id, 'Other')).edited).toBe(true);
});

it('lets nobody else change a message', async () => {
  const message = await send(ann, group, { body: 'Mine' });
  expect(await tryEdit(ben, message.id, 'Not yours')).toBe(404);
  expect(await tryEdit(cat, message.id, 'Not yours')).toBe(404);
  expect(await get(ben, message.id)).toEqual(message);
  // Someone who has left has no say in the group anymore.
  const last = await send(ben, group, { body: 'Bye' });
  await ben.client.code('DELETE', `/conversations/${group}/members/${last.senderId}`);
  expect(await tryEdit(ben, last.id, 'I am back')).toBe(404);
  expect((await get(ann, last.id)).body).toBe('Bye');
});

it('cannot bring back an unsent message, or change a line about the group', async () => {
  const gone = await send(ann, chat, { body: 'Oops' });
  await ann.client.code('DELETE', `/messages/${gone.id}`);
  expect(await tryEdit(ann, gone.id, 'Back again')).toBe(404);
  expect(await get(ben, gone.id)).toMatchObject({ body: '', unsent: true, edited: false });
  const { messages } = await ann.client.json(`/conversations/${group}/messages`);
  const notice = messages.find((message: { notice: string }) => message.notice === 'created');
  expect(await tryEdit(ann, notice.id, 'Hacked')).toBe(404);
});

it('allows an empty text only next to photos', async () => {
  const photo = await send(ann, chat, { body: 'Look', assetIds: [ann.photos[0]!] });
  expect(await edit(ann, photo.id, '')).toMatchObject({ body: '', edited: true, photoCount: 1 });
  const text = await send(ann, chat, { body: 'Text' });
  expect(await tryEdit(ann, text.id, '')).toBe(400);
  expect(await tryEdit(ann, text.id, '   ')).toBe(400);
  expect(await tryEdit(ann, text.id, 'x'.repeat(4001))).toBe(400);
  expect(await tryEdit(ann, text.id, 5)).toBe(400);
  expect(await tryEdit(ann, text.id, 'null \0 character')).toBe(400);
  expect((await get(ann, text.id)).body).toBe('Text');
});

it('points a reply to one photo, also beyond the first few', async () => {
  const album = await send(ann, chat, { body: 'Our trip', assetIds: ann.photos });
  const { photos } = await ben.client.json(`/messages/${album.id}/photos`);
  expect(photos).toHaveLength(6);
  const answer = await send(ben, chat, {
    body: 'Love this one',
    replyTo: album.id,
    replyPhoto: photos[5].id,
  });
  expect(answer.replyTo).toMatchObject({ id: album.id, photo: photos[5], photoIndex: 5 });
  const whole = await send(ben, chat, { body: 'All great', replyTo: album.id });
  expect(whole.replyTo).toMatchObject({ photo: photos[0], photoIndex: null });
  const first = await send(ben, chat, {
    body: 'The first',
    replyTo: album.id,
    replyPhoto: photos[0].id,
  });
  expect(first.replyTo).toMatchObject({ photo: photos[0], photoIndex: 0 });

  await ann.client.code('DELETE', `/messages/${album.id}`);
  expect((await get(ben, answer.id)).replyTo).toMatchObject({
    unsent: true,
    photo: null,
    photoIndex: null,
  });
});

it('refuses a photo that is not in the message', async () => {
  const [one, two] = [
    await send(ann, chat, { assetIds: [ann.photos[0]!] }),
    await send(ann, chat, { assetIds: [ann.photos[1]!] }),
  ];
  const attempt = (replyTo: unknown, replyPhoto: unknown) =>
    ben.client.code('POST', `/conversations/${chat}/messages`, {
      clientId: randomUUID(),
      body: 'Nice',
      replyTo,
      replyPhoto,
    });
  expect(await attempt(one.id, two.photos[0].id)).toBe(400);
  expect(await attempt(one.id, ann.photos[0])).toBe(400);
  expect(await attempt(one.id, randomUUID())).toBe(400);
  expect(await attempt(undefined, one.photos[0].id)).toBe(400);
  expect(await attempt(one.id, 'nonsense')).toBe(400);
  expect(await attempt(one.id, one.photos[0].id)).toBe(201);
});
