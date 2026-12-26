/** Videos can carry a location. Who gets the original, and who only the copy Immich made. */
import pg from 'pg';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { gateway, uploadVideo } from './helpers.ts';
import { createPerson, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;
/** Immich plays H.264 as it is, and converts MPEG-4. */
let plain: string, converted: string;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
/** In the metadata of every test video, standing in for its location. */
const MARK = 'secret-place';

/** Waits until Immich has made its copy. */
const isConverted = (id: string) =>
  vi.waitFor(async () => expect(await gateway.isConverted(ann.immich.token, id)).toBe(true), {
    timeout: 30_000,
    interval: 250,
  });

beforeAll(async () => {
  await db.connect();
  [ann, ben] = await Promise.all([createPerson('Ann'), createPerson('Ben')]);
  [plain, converted] = await Promise.all([
    uploadVideo(ann.immich, 'libx264', MARK),
    uploadVideo(ann.immich, 'mpeg4', MARK),
  ]);
  await isConverted(converted);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
}, 60_000);
afterAll(async () => {
  await db.end();
  await Promise.all([ann, ben].map((person) => person?.remove()));
});

const play = async (person: TestPerson, photoId: string, range?: string) => {
  const response = await person.client.request(`/api/v1/media/${photoId}/video`, {
    headers: range ? { range } : {},
  });
  return {
    status: response.status,
    text: Buffer.from(await response.arrayBuffer()).toString('latin1'),
  };
};
/** As sent before Connect checked this, or before Immich's converted copy was deleted. */
const forbidSaving = (messageId: string) =>
  db.query('update messages set allow_save = false where id = $1', [messageId]);

it('shares the original when the sender allows saving', async () => {
  const { photos } = await send(ann, chat, { assetIds: [plain], allowSave: true });
  const { status, text } = await play(ben, photos[0].id);
  expect(status).toBe(200);
  expect(text.includes(MARK)).toBe(true);
});

it('shares only the converted copy when the sender does not', async () => {
  const { photos } = await send(ann, chat, { assetIds: [converted] });
  const { status, text } = await play(ben, photos[0].id);
  expect(status).toBe(200);
  expect(text.length).toBeGreaterThan(1000);
  expect(text.includes(MARK)).toBe(false);
  expect((await play(ben, photos[0].id, 'bytes=0-99')).status).toBe(206);
});

it('does not send a video without saving when only the original exists', async () => {
  const response = await ann.client.request(`/api/v1/conversations/${chat}/messages`, {
    method: 'POST',
    json: { clientId: crypto.randomUUID(), assetIds: [converted, plain], allowSave: false },
  });
  expect(response.status).toBe(400);
  expect((await response.json()).error.message).toContain('only the original');
});

it('never plays that original to someone who may not save it', async () => {
  const message = await send(ann, chat, { assetIds: [plain], allowSave: true });
  await forbidSaving(message.id);
  const { id } = message.photos[0];
  for (const [range, expected] of [
    [undefined, 403],
    ['bytes=0-99', 403],
    ['bytes=-500', 403],
    // Past the end, where Immich itself has nothing to send.
    ['bytes=99999999-', 410],
  ] as const) {
    const { status, text } = await play(ben, id, range);
    expect(status, range).toBe(expected);
    expect(text.includes(MARK)).toBe(false);
  }
  // Its owner has it anyway.
  expect((await play(ann, id)).status).toBe(200);
  expect(await ben.client.code('GET', `/media/${id}/preview`)).toBe(200);
});

it('refuses when nobody can tell which file it is', { timeout: 60_000 }, async () => {
  const video = await uploadVideo(ann.immich, 'mpeg4', MARK);
  await isConverted(video);
  const { photos } = await send(ann, chat, { assetIds: [video] });
  await ann.client.post('/auth/logout').catch(() => {});
  expect((await play(ben, photos[0].id)).status).toBe(403);
});

it('tells a converted copy from the original by its size', async () => {
  const { token } = ann.immich;
  const size = async (id: string) =>
    Number(
      (await gateway.openMedia({ type: 'session', token }, id, 'video', 'bytes=0-0')).headers
        .get('content-range')!
        .split('/')[1],
    );
  expect(await gateway.isConverted(token, converted, await size(converted))).toBe(true);
  expect(await gateway.isConverted(token, plain, await size(plain))).toBe(false);
  const { response } = await gateway.openOriginal({ type: 'session', token }, converted);
  const original = (await response.arrayBuffer()).byteLength;
  expect(await gateway.isConverted(token, converted, original)).toBe(false);
  // Only its owner can ask.
  expect(await gateway.isConverted(ben.immich.token, converted)).toBe(false);
});
