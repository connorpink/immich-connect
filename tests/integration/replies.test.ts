/** Answering messages and reacting to them, and what each person may see of that. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LiveEvent, Message } from '../../src/lib/contracts.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson, cat: TestPerson;
let chat: string, group: string, annId: string, benId: string;

beforeAll(async () => {
  [ann, ben, cat] = await Promise.all([
    createPerson('Ann', { photos: 1 }),
    createPerson('Ben'),
    createPerson('Cat'),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
  group = (await ann.client.post('/groups', { title: 'All', immichUserIds: [ben.immichId] })).id;
  [annId, benId] = [(await ann.client.json('/me')).id, (await ben.client.json('/me')).id];
});
afterAll(() => Promise.all([ann, ben, cat].map((person) => person?.remove())));

const messagesOf = async (person: TestPerson, id: string): Promise<Message[]> =>
  (await person.client.json(`/conversations/${id}/messages`)).messages;
const find = async (person: TestPerson, id: string, messageId: string) =>
  (await messagesOf(person, id)).find((message) => message.id === messageId);
const react = (person: TestPerson, messageId: string, emoji: unknown) =>
  person.client.json(`/messages/${messageId}/reaction`, { method: 'PUT', json: { emoji } });
const tryReact = (person: TestPerson, messageId: string, emoji: unknown) =>
  person.client.code('PUT', `/messages/${messageId}/reaction`, { emoji });
const tryReply = (person: TestPerson, id: string, replyTo: unknown) =>
  person.client.code('POST', `/conversations/${id}/messages`, {
    clientId: randomUUID(),
    body: 'Answer',
    replyTo,
  });

/** The live events a person receives while `run` is busy, until one is about `messageId`. */
async function eventAbout(person: TestPerson, messageId: string, run: () => Promise<unknown>) {
  const stop = new AbortController();
  const response = await person.client.request('/api/v1/events', { signal: stop.signal });
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let text = (await reader.read()).value ?? '';
  await run();
  const limit = setTimeout(() => stop.abort(), 5000);
  try {
    while (!text.includes(messageId)) text += (await reader.read()).value ?? '';
  } finally {
    clearTimeout(limit);
    stop.abort();
  }
  const line = text.split('\n').find((part) => part.includes(messageId))!;
  return JSON.parse(line.slice(line.indexOf('{'))) as LiveEvent;
}

it('shows what a message answers, with its first photo', async () => {
  const photo = await send(ann, chat, { body: 'x'.repeat(500), assetIds: ann.photos });
  const answer = await send(ben, chat, { body: 'Where is this?', replyTo: photo.id });
  const quote = {
    id: photo.id,
    seq: photo.seq,
    senderId: annId,
    senderName: 'Ann',
    body: 'x'.repeat(200),
    photo: photo.photos[0],
    photoIndex: null,
    unsent: false,
  };
  expect(answer.replyTo).toEqual(quote);
  expect((await find(ann, chat, answer.id))!.replyTo).toEqual(quote);
  expect(photo.replyTo).toBeNull();
  // Sending the same one again gives the same answer.
  const clientId = randomUUID();
  const twice = [1, 2].map(() => send(ben, chat, { body: 'Once', clientId, replyTo: photo.id }));
  const [first, second] = await Promise.all(twice);
  expect(second).toEqual(first);
});

it('does not cut an emoji in half when shortening', async () => {
  const long = await send(ann, chat, { body: '🎄'.repeat(300) });
  const answer = await send(ben, chat, { body: 'Merry!', replyTo: long.id });
  expect(answer.replyTo.body).toBe('🎄'.repeat(200));
});

it('refuses to answer what is not in this chat, or gone', async () => {
  const elsewhere = await send(ann, group, { body: 'Only for the group' });
  const gone = await send(ann, chat, { body: 'Oops' });
  await ann.client.code('DELETE', `/messages/${gone.id}`);
  const notice = (await messagesOf(ann, group)).find((message) => message.notice)!;
  // Ben is in both chats, so only the mix-up can be the reason.
  expect(await tryReply(ben, chat, elsewhere.id)).toBe(404);
  expect(await tryReply(cat, chat, elsewhere.id)).toBe(404);
  expect(await tryReply(ben, chat, randomUUID())).toBe(404);
  expect(await tryReply(ben, chat, gone.id)).toBe(400);
  expect(await tryReply(ben, group, notice.id)).toBe(400);
  expect(await tryReply(ben, chat, 'nonsense')).toBe(400);
  expect((await messagesOf(ben, chat)).some(({ body }) => body === 'Answer')).toBe(false);
});

it('takes an unsent message out of the answers to it', async () => {
  const secret = await send(ann, chat, { body: 'Do not read this', assetIds: ann.photos });
  const answer = await send(ben, chat, { body: 'Read it', replyTo: secret.id });
  await react(ben, secret.id, '😮');
  const event = await eventAbout(ben, secret.id, () =>
    ann.client.code('DELETE', `/messages/${secret.id}`),
  );
  expect(event).toEqual({ type: 'message', conversationId: chat, messageId: secret.id });
  const after = await ben.client.request(`/api/v1/messages/${answer.id}`);
  const text = await after.text();
  expect(text).not.toContain('Do not read this');
  expect(JSON.parse(text)).toMatchObject({
    body: 'Read it',
    replyTo: { id: secret.id, body: '', photo: null, unsent: true },
  });
  expect(await ben.client.json(`/messages/${secret.id}`)).toMatchObject({
    unsent: true,
    reactions: [],
    replyTo: null,
  });
  expect(await media(ben, secret.photos[0].id, 'thumbnail')).toBe(410);
});

it('keeps one reaction per person', async () => {
  const message = await send(ann, chat, { body: 'Good news' });
  expect(message.reactions).toEqual([]);
  const event = await eventAbout(ann, message.id, () => react(ben, message.id, '👍'));
  expect(event).toEqual({ type: 'message', conversationId: chat, messageId: message.id });
  await react(ann, message.id, '🔥');
  await react(ben, message.id, '❤️');
  const both = [
    { userId: benId, name: 'Ben', emoji: '❤️' },
    { userId: annId, name: 'Ann', emoji: '🔥' },
  ];
  expect((await find(ann, chat, message.id))!.reactions).toEqual(both);
  expect((await react(ben, message.id, null)).reactions).toEqual([both[1]]);
  expect((await react(ben, message.id, null)).reactions).toEqual([both[1]]);
  // It is no new message: nothing becomes unread.
  await ben.client.code('POST', `/conversations/${chat}/read`, { seq: message.seq });
  await react(ann, message.id, '👎');
  const { conversations } = await ben.client.json('/conversations');
  expect(conversations.find(({ id }: { id: string }) => id === chat)).toMatchObject({
    unreadCount: 0,
    lastMessage: { id: message.id },
  });
});

it('accepts any single emoji, and only on real messages', async () => {
  const message = await send(ann, chat, { body: 'Hm' });
  // Also with a skin color, made of several characters, and a flag.
  for (const emoji of ['🍕', '👍🏽', '👩🏽‍❤️‍💋‍👨🏿', '🏴󠁧󠁢󠁳󠁣󠁴󠁿'])
    expect((await react(ben, message.id, emoji)).reactions).toMatchObject([{ emoji }]);
  for (const emoji of ['hello', '', 5, undefined, '👍👍', '7', '👍 ', '\0', '👍'.repeat(1000)])
    expect(await tryReact(ben, message.id, emoji)).toBe(400);
  const notice = (await messagesOf(ann, group)).find(({ notice }) => notice)!;
  expect(await tryReact(ben, notice.id, '👍')).toBe(400);
  await ann.client.code('DELETE', `/messages/${message.id}`);
  expect(await tryReact(ben, message.id, '👍')).toBe(400);
  expect(await tryReact(cat, message.id, '👍')).toBe(404);
});

it('hides older messages from people added later, also inside replies', async () => {
  const old = await send(ann, group, { body: 'Before Cat came', assetIds: ann.photos });
  await ann.client.code('POST', `/conversations/${group}/members`, {
    immichUserIds: [cat.immichId],
  });
  const answer = await send(ben, group, { body: 'True', replyTo: old.id });
  expect((await find(ann, group, answer.id))!.replyTo).toMatchObject({ body: 'Before Cat came' });
  expect(await find(cat, group, answer.id)).toMatchObject({ body: 'True', replyTo: null });
  // The chat list carries the last message too.
  const [entry] = (await cat.client.json('/conversations')).conversations;
  expect(entry.lastMessage).toMatchObject({ id: answer.id, replyTo: null });
  expect(cat.client.received).not.toContain('Before Cat came');
  expect(cat.client.received).not.toContain(old.id);

  expect(await cat.client.status(`/messages/${old.id}`)).toBe(404);
  expect(await cat.client.status(`/messages/${old.id}/photos`)).toBe(404);
  expect(await tryReact(cat, old.id, '👍')).toBe(404);
  expect(await tryReply(cat, group, old.id)).toBe(404);
  expect((await react(cat, answer.id, '😂')).replyTo).toBeNull();

  // Reactions stay after someone leaves, but they cannot change them any more.
  const { id: catId } = await cat.client.json('/me');
  await cat.client.code('DELETE', `/conversations/${group}/members/${catId}`);
  expect(await tryReact(cat, answer.id, null)).toBe(404);
  expect((await find(ann, group, answer.id))!.reactions).toEqual([
    { userId: catId, name: 'Cat', emoji: '😂' },
  ]);
});
