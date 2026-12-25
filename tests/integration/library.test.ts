import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LibraryPhoto } from '../../src/lib/contracts.ts';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;
const ids = (page: { photos: LibraryPhoto[] }) => page.photos.map((photo) => photo.id);

beforeAll(async () => {
  [ann, ben] = await Promise.all([
    createPerson('Ann', { photos: 4 }),
    createPerson('Ben', { photos: 1 }),
  ]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(() => Promise.all([ann, ben].map((person) => person?.remove())));

it('finds photos by album, person and date', async () => {
  const as = raw(ann.immich.token);
  const album = await sdk.createAlbum(
    { createAlbumDto: { albumName: 'Trip', assetIds: ann.photos.slice(0, 2) } },
    as,
  );
  const person = await sdk.createPerson({ personCreateDto: { name: 'Grandma' } }, as);
  const face = { imageWidth: 100, imageHeight: 100, x: 10, y: 10, width: 50, height: 50 };
  await sdk.createFace(
    { assetFaceCreateDto: { assetId: ann.photos[2]!, personId: person.id, ...face } },
    as,
  );
  await sdk.updateAssets(
    { assetBulkUpdateDto: { ids: [ann.photos[3]!], dateTimeOriginal: '2015-03-04T12:00:00.000Z' } },
    as,
  );

  const { albums } = await ann.client.json('/library/albums');
  expect(albums).toMatchObject([{ name: 'Trip', count: 2, own: true, shared: false }]);
  expect(ids(await ann.client.json(`/library?albumId=${album.id}`)).sort()).toEqual(
    ann.photos.slice(0, 2).sort(),
  );
  const { people } = await ann.client.json('/library/people');
  expect(people).toMatchObject([{ name: 'Grandma' }]);
  expect(ids(await ann.client.json(`/library?personId=${person.id}`))).toEqual([ann.photos[2]]);
  await expect
    .poll(async () => ids(await ann.client.json('/library?before=2016-01-01T00:00:00.000Z')))
    .toEqual([ann.photos[3]]);

  // Someone else's album and person stay private.
  expect(await ben.client.status(`/library?albumId=${album.id}`)).toBe(400);
  expect(await ben.client.status(`/library/people/${person.id}/thumbnail`)).toBe(404);
  const asBen = await ben.client.request(`/api/v1/library?personId=${person.id}`);
  expect(asBen.ok ? ids(await asBen.json()) : []).toEqual([]);
});

it('collects photos in Immich and sends them', async () => {
  expect(await ann.client.json('/outbox')).toMatchObject({ ready: false, photos: [] });
  const { albumId } = await ann.client.post('/outbox');
  // Setting it up again must not create a second album.
  expect((await ann.client.post('/outbox')).albumId).toBe(albumId);

  await sdk.addAssetsToAlbum(
    { id: albumId, bulkIdsDto: { ids: ann.photos.slice(0, 3) } },
    raw(ann.immich.token),
  );
  const outbox = await ann.client.json('/outbox');
  expect(ids(outbox).sort()).toEqual(ann.photos.slice(0, 3).sort());
  const { albums } = await ann.client.json('/library/albums');
  expect(albums.map(({ id }: { id: string }) => id)).not.toContain(albumId);

  const message = await send(ann, chat, { assetIds: ann.photos.slice(0, 2) });
  expect(await media(ben, message.photos[0].id)).toBe(200);
  expect(ids(await ann.client.json('/outbox'))).toEqual([ann.photos[2]]);
  await ann.client.request('/api/v1/outbox/clear', {
    method: 'POST',
    json: { assetIds: [ann.photos[2]] },
  });
  expect(ids(await ann.client.json('/outbox'))).toEqual([]);
  // Leaving the album does not delete anything.
  expect(ids(await ann.client.json('/library'))).toHaveLength(4);

  await sdk.deleteAlbum({ id: albumId }, raw(ann.immich.token));
  expect(await ann.client.json('/outbox')).toMatchObject({ ready: false });
});

it('shows what was added last first, whatever the photo date', async () => {
  const as = raw(ann.immich.token);
  const { albumId } = await ann.client.post('/outbox');
  // Oldest photo last in time, so photo dates alone would give the opposite order.
  const [a, b, c] = ann.photos as [string, string, string];
  for (const [id, year] of [
    [a, 2001],
    [b, 2020],
    [c, 2010],
  ] as const)
    await sdk.updateAssets(
      { assetBulkUpdateDto: { ids: [id], dateTimeOriginal: `${year}-01-01T12:00:00.000Z` } },
      as,
    );
  const add = (ids: string[]) => sdk.addAssetsToAlbum({ id: albumId, bulkIdsDto: { ids } }, as);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 1200));
  await add([b]);
  await pause();
  await add([c]);
  await pause();
  await add([a]);
  expect(ids(await ann.client.json('/outbox'))).toEqual([a, c, b]);

  // Taking one out and adding it again counts as new, although Connect saw it before.
  await sdk.removeAssetFromAlbum({ id: albumId, bulkIdsDto: { ids: [b] } }, as);
  expect(ids(await ann.client.json('/outbox'))).toEqual([a, c]);
  await pause();
  await add([b]);
  expect(ids(await ann.client.json('/outbox'))).toEqual([b, a, c]);
  await sdk.deleteAlbum({ id: albumId }, as);
});

it("keeps other people's photos for the chat with their owner", async () => {
  const cat = await createPerson('Cat');
  const withCat = (await ann.client.post('/conversations', { immichUserId: cat.immichId })).id;
  const { albumId } = await ann.client.post('/outbox');
  const as = raw(ann.immich.token);
  await sdk.createPartner(
    { partnerCreateDto: { sharedWithId: ann.immichId } },
    raw(ben.immich.token),
  );
  // What Ann does in Immich: put a photo of Ben's, and one of hers, into the album.
  const mixed = [ann.photos[0]!, ben.photos[0]!];
  await sdk.addAssetsToAlbum({ id: albumId, bulkIdsDto: { ids: mixed } }, as);
  const { photos } = await ann.client.json('/outbox');
  expect(ids({ photos }).sort()).toEqual([...mixed].sort());
  for (const photo of photos) expect(photo.own).toBe(photo.id === ann.photos[0]);

  const refused = await ann.client.code('POST', `/conversations/${withCat}/messages`, {
    clientId: crypto.randomUUID(),
    assetIds: ben.photos,
  });
  expect(refused).toBe(400);
  expect((await ann.client.json('/outbox')).photos).toHaveLength(2);

  const message = await send(ann, chat, { body: 'Nice one', assetIds: ben.photos });
  // It left the album, so this now works through partner sharing alone.
  expect(ids(await ann.client.json('/outbox'))).toEqual([ann.photos[0]]);
  for (const person of [ann, ben]) expect(await media(person, message.photos[0].id)).toBe(200);
  // Ben still has his photo.
  expect(ids(await ben.client.json('/library'))).toEqual(ben.photos);
  await cat.remove();
});
