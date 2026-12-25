import pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
/** Longer than Connect caches its checks with Immich. */
const recheck = { timeout: 45_000, interval: 1000 };

const linksOf = (person: TestPerson) => sdk.getAllSharedLinks({}, raw(person.immich.token));

beforeAll(async () => {
  await db.connect();
  [ann, ben] = await Promise.all([
    createPerson('Ann', { photos: 6 }),
    createPerson('Ben', { photos: 1 }),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(async () => {
  await db.end();
  await Promise.all([ann, ben].map((person) => person?.remove()));
});

it('shares several photos through one link, whose key stays on the server', async () => {
  const message = await send(ann, chat, { body: 'look', assetIds: ann.photos.slice(0, 2) });
  expect(message.photos).toHaveLength(2);
  const links = await linksOf(ann);
  expect(links).toHaveLength(1);
  const link = links[0]!;
  expect(link).toMatchObject({ allowDownload: false, allowUpload: false, showMetadata: false });

  for (const photo of message.photos)
    for (const variant of ['thumbnail', 'preview'])
      expect(await media(ben, photo.id, variant)).toBe(200);
  expect(await media(ben, message.photos[0].id, 'video')).toBe(404);
  expect(await media(ben, message.photos[0].id, 'original')).toBe(404);
  await Promise.all(
    [ann, ben].map(async ({ client }) => {
      await client.json(`/conversations/${chat}/messages`);
      await client.json('/conversations');
      await client.request('/');
    }),
  );

  for (const person of [ann, ben]) {
    expect(person.client.received).not.toContain(link.key);
    const devices = await sdk.getSessions(raw(person.immich.token));
    expect(devices.length).toBeGreaterThan(1);
    expect(person.client.received).not.toMatch(/immichToken|accessToken|immich_token/);
  }
  // The recipient is not told the Immich ID of the photo either.
  expect(ben.client.received).not.toContain(ann.photos[0]);

  const { rows } = await db.query('select secret from media_grants where message_id = $1', [
    message.id,
  ]);
  expect(rows[0].secret.includes(Buffer.from(link.key))).toBe(false);
  expect(rows[0].secret.length).toBeGreaterThan(link.key.length);
});

it('refuses photos the sender can see but does not own, or has locked', async () => {
  // Partner sharing lets Ben open Ann's photos, and Immich would even let Ben share them on.
  await sdk.createPartner(
    { partnerCreateDto: { sharedWithId: ben.immichId } },
    raw(ann.immich.token),
  );
  const seen = await sdk.getAssetInfo({ id: ann.photos[0]! }, raw(ben.immich.token));
  expect(seen.ownerId).toBe(ann.immichId);
  const links = (await linksOf(ben)).length;
  const attempt = (person: TestPerson, id: string) =>
    person.client.code('POST', `/conversations/${chat}/messages`, {
      clientId: crypto.randomUUID(),
      body: '',
      assetIds: [id],
    });
  expect(await attempt(ben, ann.photos[0]!)).toBe(400);
  expect(await linksOf(ben)).toHaveLength(links);
  await sdk.removePartner({ id: ben.immichId }, raw(ann.immich.token));

  const [locked] = ben.photos as [string];
  await sdk.updateAssets(
    { assetBulkUpdateDto: { ids: [locked], visibility: sdk.AssetVisibility.Locked } },
    raw(ben.immich.token),
  );
  expect(await attempt(ben, locked)).toBe(400);
  expect(await linksOf(ben)).toHaveLength(links);
});

it('unsend removes the photo and its link', async () => {
  const before = (await linksOf(ann)).length;
  const message = await send(ann, chat, { body: 'oops', assetIds: [ann.photos[2]!] });
  expect(await media(ben, message.photos[0].id)).toBe(200);
  expect(await ann.client.status(`/messages/${message.id}`, { method: 'DELETE' })).toBe(204);
  expect(await media(ben, message.photos[0].id)).toBe(410);
  expect(await linksOf(ann)).toHaveLength(before);
  const { messages } = await ben.client.json(`/conversations/${chat}/messages`);
  expect(messages.at(-1)).toMatchObject({ unsent: true, body: '', photos: [] });
  const { rows } = await db.query('select body from messages where id = $1', [message.id]);
  expect(rows[0].body).toBe('');
});

it('deleting the link in Immich removes the photo from the chat', async () => {
  const known = new Set((await linksOf(ann)).map((link) => link.id));
  const message = await send(ann, chat, { assetIds: [ann.photos[3]!] });
  const link = (await linksOf(ann)).find(({ id }) => !known.has(id))!;
  await sdk.removeSharedLink({ id: link.id }, raw(ann.immich.token));
  expect(await media(ben, message.photos[0].id)).toBe(410);
});

it(
  'stops showing only the photo that moves to the locked folder',
  { timeout: 60_000 },
  async () => {
    const message = await send(ann, chat, { assetIds: [ann.photos[4]!, ann.photos[5]!] });
    expect(await media(ben, message.photos[0].id)).toBe(200);
    await sdk.updateAssets(
      {
        assetBulkUpdateDto: { ids: [ann.photos[4]!], visibility: sdk.AssetVisibility.Locked },
      },
      raw(ann.immich.token),
    );
    await expect.poll(() => media(ben, message.photos[0].id), recheck).toBe(410);
    expect(await media(ben, message.photos[1].id)).toBe(200);
    const link = (await linksOf(ann)).find(({ assets }) =>
      assets.some(({ id }) => id === ann.photos[5]),
    );
    expect(link!.assets.map(({ id }) => id)).toEqual([ann.photos[5]]);
  },
);
