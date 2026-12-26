/** Sending again when it is unknown whether the first try arrived. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Message } from '../../src/lib/contracts.ts';
import { createPerson, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;

beforeAll(async () => {
  [ann, ben] = await Promise.all([createPerson('Ann', { photos: 2 }), createPerson('Ben')]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(() => Promise.all([ann, ben].map((person) => person?.remove())));

const post = async (json: Record<string, unknown>) => {
  const response = await ann.client.request(`/api/v1/conversations/${chat}/messages`, {
    method: 'POST',
    json,
  });
  return { status: response.status, answer: await response.json() };
};
const copies = async (clientId: string): Promise<Message[]> =>
  (await ben.client.json(`/conversations/${chat}/messages`)).messages.filter(
    (message: Message) => message.clientId === clientId,
  );

it('answers with the same message when nothing changed', async () => {
  const question = await send(ben, chat, { body: 'Which one?' });
  for (const content of [
    { body: 'Hi' },
    // Has no meaning without photos.
    { body: 'Hi', allowSave: true },
    { body: 'These', assetIds: ann.photos, allowSave: true, replyTo: question.id },
    { assetIds: [ann.photos[0]] },
  ]) {
    const json = { clientId: randomUUID(), ...content };
    const [first, second] = [await post(json), await post(json)];
    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.answer.id).toBe(first.answer.id);
  }
});

it('says so when only the text changed, and changes nothing itself', async () => {
  const clientId = randomUUID();
  const { answer: first } = await post({ clientId, body: 'Helo', assetIds: ann.photos });
  const { status, answer } = await post({ clientId, body: 'Hello', assetIds: ann.photos });
  expect(status).toBe(409);
  expect(answer).toMatchObject({
    error: { code: 'already_sent' },
    sent: { id: first.id, body: 'Helo' },
    onlyText: true,
  });
  expect(await copies(clientId)).toMatchObject([{ body: 'Helo', edited: false }]);

  // What the app does then. A late copy of the first try does not undo it.
  await ann.client.request(`/api/v1/messages/${first.id}`, {
    method: 'PATCH',
    json: { body: 'Hello' },
  });
  expect((await post({ clientId, body: 'Helo', assetIds: ann.photos })).status).toBe(409);
  expect((await post({ clientId, body: 'Hello', assetIds: ann.photos })).status).toBe(201);
  expect(await copies(clientId)).toMatchObject([{ body: 'Hello', edited: true }]);
});

it('does not call it a change of text when more is different', async () => {
  const question = await send(ben, chat, { body: 'Which one?' });
  const [one, two] = ann.photos;
  const first = { body: 'This', assetIds: [one], allowSave: false };
  for (const change of [
    { assetIds: [two] },
    { assetIds: [one, two] },
    { assetIds: [] },
    { allowSave: true },
    { replyTo: question.id },
  ]) {
    const clientId = randomUUID();
    await post({ clientId, ...first });
    const { status, answer } = await post({ clientId, ...first, ...change });
    expect(status, JSON.stringify(change)).toBe(409);
    expect(answer.onlyText).toBe(false);
    expect(await copies(clientId)).toMatchObject([{ photoCount: 1, canSave: false }]);
  }
});

it('does not bring back a message that was unsent', async () => {
  const json = { clientId: randomUUID(), body: 'Oops' };
  const { answer: first } = await post(json);
  await ann.client.code('DELETE', `/messages/${first.id}`);
  const { status, answer } = await post(json);
  expect(status).toBe(409);
  expect(answer).toMatchObject({ onlyText: false, sent: { unsent: true, body: '' } });
});

it('creates one message when different versions arrive at once', async () => {
  const clientId = randomUUID();
  const answers = await Promise.all(['A', 'B', 'C'].map((body) => post({ clientId, body })));
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
  expect(await copies(clientId)).toHaveLength(1);
});
