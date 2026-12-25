import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LibraryPhoto } from '../../src/lib/contracts.ts';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

// Ann's album with Ben and Cat holds a photo of each of them. Nobody is anyone's partner.
let ann: TestPerson, ben: TestPerson, cat: TestPerson, dan: TestPerson;
let albumId: string, withAnn: string;
const ids = (page: { photos: LibraryPhoto[] }) => page.photos.map((photo) => photo.id).sort();
const attempt = (chat: string, assetIds: string[]) =>
  ben.client.code('POST', `/conversations/${chat}/messages`, {
    clientId: crypto.randomUUID(),
    assetIds,
  });

beforeAll(async () => {
  [ann, ben, cat, dan] = await Promise.all([
    createPerson('Ann', { photos: 2 }),
    createPerson('Ben', { photos: 1 }),
    createPerson('Cat', { photos: 1 }),
    createPerson('Dan'),
  ]);
  const album = await sdk.createAlbum(
    {
      createAlbumDto: {
        albumName: 'Trip',
        assetIds: [ann.photos[0]!],
        albumUsers: [ben, cat].map(({ immichId }) => ({
          userId: immichId,
          role: sdk.AlbumUserRole.Editor,
        })),
      },
    },
    raw(ann.immich.token),
  );
  albumId = album.id;
  for (const person of [ben, cat])
    await sdk.addAssetsToAlbum(
      { id: albumId, bulkIdsDto: { ids: person.photos } },
      raw(person.immich.token),
    );
  withAnn = (await ben.client.post('/conversations', { immichUserId: ann.immichId })).id;
});
afterAll(() => Promise.all([ann, ben, cat, dan].map((person) => person?.remove())));

it("shows everyone's photos, or only mine", async () => {
  const { albums } = await ben.client.json('/library/albums');
  expect(albums).toMatchObject([{ id: albumId, own: false, shared: true, count: 3 }]);
  expect((await ann.client.json('/library/albums')).albums).toMatchObject([{ own: true }]);

  const all = await ben.client.json(`/library?albumId=${albumId}`);
  expect(ids(all)).toEqual([ann.photos[0], ben.photos[0], cat.photos[0]].sort());
  for (const photo of all.photos) {
    expect(photo.own).toBe(photo.ownerId === ben.immichId);
    expect(await ben.client.status(`/library/${photo.id}/thumbnail`)).toBe(200);
  }
  const mine = await ben.client.json(`/library?albumId=${albumId}&mine=true`);
  expect(ids(mine)).toEqual(ben.photos);
  // Only albums mix people. My library stays mine.
  expect(ids(await ben.client.json('/library'))).toEqual(ben.photos);
  expect(await dan.client.status(`/library?albumId=${albumId}`)).toBe(400);
});

it('lets me send such a photo to its owner only', async () => {
  const chatWith = async (person: TestPerson) =>
    (await ben.client.post('/conversations', { immichUserId: person.immichId })).id;
  for (const other of [cat, dan])
    expect(await attempt(await chatWith(other), [ann.photos[0]!])).toBe(400);
  expect(await attempt(withAnn, cat.photos)).toBe(400);
  // Not in the album, so Ben cannot see it at all.
  expect(await attempt(withAnn, [ann.photos[1]!])).toBe(400);

  const message = await send(ben, withAnn, { body: 'This one!', assetIds: [ann.photos[0]!] });
  for (const person of [ann, ben]) expect(await media(person, message.photos[0].id)).toBe(200);
  expect(await sdk.getAllSharedLinks({}, raw(ben.immich.token))).toEqual([]);

  // Leaving the album ends Ben's access, as it does in Immich.
  await sdk.removeUserFromAlbum({ id: albumId, userId: ben.immichId }, raw(ann.immich.token));
  expect(await media(ben, message.photos[0].id)).toBe(410);
  expect(await media(ann, message.photos[0].id)).toBe(200);
});
