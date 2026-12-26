/** Sending a partner a photo of their own, to talk about it without copying or re-sharing it. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LibraryPhoto } from '../../src/lib/contracts.ts';
import { raw, sdk } from './helpers.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

// Ann shares her timeline with Ben and Cat. Nobody shares theirs with her.
let ann: TestPerson, ben: TestPerson, cat: TestPerson;
let withAnn: string, withCat: string;
const ids = (page: { photos: LibraryPhoto[] }) => page.photos.map((photo) => photo.id);
const linksOf = (person: TestPerson) => sdk.getAllSharedLinks({}, raw(person.immich.token));
const libraryOf = async (person: TestPerson) =>
  (await sdk.getAssetStatistics({}, raw(person.immich.token))).total;
const annsPhotos = (query = '') => `/library?partnerId=${ann.immichId}${query}`;
const attempt = (person: TestPerson, chat: string, assetIds: string[]) =>
  person.client.code('POST', `/conversations/${chat}/messages`, {
    clientId: crypto.randomUUID(),
    body: '',
    assetIds,
  });
const update = (assetId: string, change: object) =>
  sdk.updateAssets({ assetBulkUpdateDto: { ids: [assetId], ...change } }, raw(ann.immich.token));

beforeAll(async () => {
  [ann, ben, cat] = await Promise.all([
    createPerson('Ann', { photos: 6 }),
    createPerson('Ben', { photos: 1 }),
    createPerson('Cat', { photos: 1 }),
  ]);
  // Newest first, with two photos in one month and gaps between the others.
  const dates = [
    '2024-05-20',
    '2024-05-10',
    '2023-11-02',
    '2019-01-01',
    '2018-07-07',
    '2017-07-07',
  ];
  for (const [i, date] of dates.entries())
    await update(ann.photos[i]!, { dateTimeOriginal: `${date}T12:00:00.000Z` });
  for (const { immichId } of [ben, cat])
    await sdk.createPartner(
      { partnerCreateDto: { sharedWithId: immichId } },
      raw(ann.immich.token),
    );
  const open = async (other: TestPerson) =>
    (await ben.client.post('/conversations', { immichUserId: other.immichId })).id;
  [withAnn, withCat] = [await open(ann), await open(cat)];
});
afterAll(() => Promise.all([ann, ben, cat].map((person) => person?.remove())));

it('lists the photos of a partner, although they are not in my own timeline', async () => {
  // Immich applies the new dates in the background.
  await expect
    .poll(async () => ids(await ben.client.json(annsPhotos())), { timeout: 15_000 })
    .toEqual(ann.photos);
  const { people } = await ben.client.json('/library/partners');
  expect(people).toEqual([{ id: ann.immichId, name: 'Ann' }]);
  const { photos } = await ben.client.json(annsPhotos());
  expect(photos[0]).toMatchObject({ own: false, kind: 'image', durationMs: null });
  expect(photos[0].takenAt).toBe('2024-05-20T12:00:00.000Z');
  // They stay apart from my own.
  expect(ids(await ben.client.json('/library'))).toEqual(ben.photos);
  expect(await ben.client.status(`/library/${ann.photos[0]}/thumbnail`)).toBe(200);
});

it.each([1, 2, 4, 6])('reads them completely in pages of %i', async (limit) => {
  const found: string[] = [];
  let cursor: string | null = '';
  for (let page = 0; cursor !== null; page++) {
    expect(page).toBeLessThan(10);
    const result: { photos: LibraryPhoto[]; nextCursor: string | null } = await ben.client.json(
      annsPhotos(`&limit=${limit}${cursor && `&cursor=${cursor}`}`),
    );
    expect(result.photos.length).toBeLessThanOrEqual(limit);
    found.push(...ids(result));
    cursor = result.nextCursor;
  }
  expect(found).toEqual(ann.photos);
});

it('jumps to a date within a month', async () => {
  const before = (time: string) => ben.client.json(annsPhotos(`&before=${time}`));
  expect(ids(await before('2024-05-15T00:00:00.000Z'))).toEqual(ann.photos.slice(1));
  expect(ids(await before('2024-05-10T12:00:00.000Z'))).toEqual(ann.photos.slice(2));
  expect(await before('2001-01-01T00:00:00.000Z')).toEqual({ photos: [], nextCursor: null });
});

it('does not list anyone who is not a partner', async () => {
  expect((await ann.client.json('/library/partners')).people).toEqual([]);
  expect(await ann.client.status(`/library?partnerId=${ben.immichId}`)).toBe(400);
  expect(await ben.client.status(`/library?partnerId=${cat.immichId}`)).toBe(400);
  expect(await ben.client.status(`/library?partnerId=${crypto.randomUUID()}`)).toBe(400);
  expect(await ben.client.status(annsPhotos('&cursor=nonsense'))).toBe(400);
  expect(await ben.client.status(annsPhotos(`&albumId=${crypto.randomUUID()}`))).toBe(400);
});

it('sends a partner their own photo without a link or a copy', async () => {
  const before = await Promise.all([libraryOf(ann), libraryOf(ben)]);
  const message = await send(ben, withAnn, {
    body: 'I love this one',
    assetIds: [ann.photos[0]!],
    allowSave: true,
  });
  const { id: annId } = await ann.client.json('/me');
  expect(message).toMatchObject({
    canSave: false,
    saveCount: 0,
    senderPhotoCount: 0,
    photos: [{ ownerId: annId }],
  });
  const [photo] = message.photos;
  for (const person of [ann, ben])
    for (const variant of ['thumbnail', 'preview'])
      expect(await media(person, photo.id, variant)).toBe(200);

  expect(await linksOf(ann)).toEqual([]);
  expect(await linksOf(ben)).toEqual([]);
  expect(await ann.client.code('POST', `/media/${photo.id}/save`, {})).toBe(400);
  expect(await Promise.all([libraryOf(ann), libraryOf(ben)])).toEqual(before);
  // Cat is Ann's partner too, but not in this chat.
  expect(await media(cat, photo.id)).toBe(404);
});

it('refuses to pass a photo of a partner on to anyone else', async () => {
  // Cat could see it in Immich herself, but that is not for Ben to decide.
  expect(await attempt(ben, withCat, [ann.photos[0]!])).toBe(400);
  const group = async (...members: TestPerson[]) =>
    (
      await ben.client.post('/groups', {
        title: '',
        immichUserIds: members.map(({ immichId }) => immichId),
      })
    ).id;
  // Even with only its owner in the group, because others can be added later.
  for (const chat of [await group(ann), await group(ann, cat)])
    expect(await attempt(ben, chat, [ann.photos[0]!])).toBe(400);
  expect(await attempt(ben, withCat, [ben.photos[0]!, ann.photos[0]!])).toBe(400);
  // Sharing goes one way: Ann cannot use Ben's photos.
  expect(await attempt(ann, withAnn, [ben.photos[0]!])).toBe(400);
  expect(await linksOf(ben)).toEqual([]);
});

it('can be mixed with my own photos, which alone get a link', async () => {
  const message = await send(ben, withAnn, {
    assetIds: [ann.photos[1]!, ben.photos[0]!],
    allowSave: true,
  });
  expect(message).toMatchObject({
    photoCount: 2,
    canSave: true,
    saveCount: 1,
    senderPhotoCount: 1,
  });
  const [link] = await linksOf(ben);
  expect(link!.assets.map(({ id }) => id)).toEqual(ben.photos);
  const [hers, his] = message.photos;
  for (const photo of [hers, his])
    for (const person of [ann, ben]) expect(await media(person, photo.id)).toBe(200);
  expect(await ann.client.code('POST', `/media/${hers.id}/save`, {})).toBe(400);
  expect(await ann.client.post(`/media/${his.id}/save`, {})).toEqual({ result: 'saved' });

  expect(await ben.client.code('DELETE', `/messages/${message.id}`)).toBe(204);
  for (const photo of [hers, his])
    for (const person of [ann, ben]) expect(await media(person, photo.id)).toBe(410);
  expect(await linksOf(ben)).toEqual([]);
});

it('lets me keep a photo of a partner that I sent, also in an album', async () => {
  const message = await send(ben, withAnn, { assetIds: [ann.photos[1]!, ben.photos[0]!] });
  const [hers, his] = message.photos;
  const { id: albumId } = await ben.client.post('/library/albums', { name: 'Favorites' });
  const save = (photo: { id: string }, body: object) =>
    ben.client.post(`/media/${photo.id}/save`, body);
  const original = await sdk.getAssetInfo({ id: ann.photos[1]! }, raw(ann.immich.token));
  const annsBefore = await libraryOf(ann);
  const bensBefore = await libraryOf(ben);

  // Hers is copied, although she was never asked: Immich lets a partner download it as well.
  expect(await save(hers, { albumId })).toEqual({ result: 'saved' });
  expect(await save(hers, { albumId })).toEqual({ result: 'already' });
  // His own is not copied.
  expect(await save(his, { albumId })).toEqual({ result: 'added' });
  expect(await libraryOf(ben)).toBe(bensBefore + 1);
  const album = (await ben.client.json(`/library?albumId=${albumId}`)) as {
    photos: LibraryPhoto[];
  };
  expect(album.photos.every(({ own }) => own)).toBe(true);
  expect(ids(album)).toHaveLength(2);
  expect(ids(album)).toContain(ben.photos[0]);
  const copy = ids(album).find((id) => id !== ben.photos[0])!;
  const saved = await sdk.getAssetInfo({ id: copy }, raw(ben.immich.token));
  expect(saved.checksum).toBe(original.checksum);
  // Nothing happens to hers.
  expect(await libraryOf(ann)).toBe(annsBefore);

  // Ann got her own photo back, and may file it too. His she may not save.
  const { id: annsAlbum } = await ann.client.post('/library/albums', { name: 'From Ben' });
  expect(await ann.client.post(`/media/${hers.id}/save`, { albumId: annsAlbum })).toEqual({
    result: 'added',
  });
  expect(await ann.client.code('POST', `/media/${his.id}/save`, { albumId: annsAlbum })).toBe(403);
  expect(ids(await ann.client.json(`/library?albumId=${annsAlbum}`))).toEqual([ann.photos[1]]);
  await sdk.deleteAssets(
    { assetBulkDeleteDto: { ids: [copy], force: true } },
    raw(ben.immich.token),
  );
});

it('disappears when its owner archives, locks or deletes it', async () => {
  const message = await send(ben, withAnn, { assetIds: ann.photos.slice(2, 5) });
  const [archived, locked, deleted] = message.photos;
  await update(ann.photos[2]!, { visibility: sdk.AssetVisibility.Archive });
  await update(ann.photos[3]!, { visibility: sdk.AssetVisibility.Locked });
  await sdk.deleteAssets({ assetBulkDeleteDto: { ids: [ann.photos[4]!] } }, raw(ann.immich.token));
  for (const photo of [archived, locked, deleted]) {
    expect(await media(ben, photo.id)).toBe(410);
    expect(await media(ben, photo.id, 'full')).toBe(410);
    expect(await ben.client.code('POST', `/media/${photo.id}/save`, {})).toBe(410);
  }
  // Ann can still open what she can open in Immich.
  expect(await media(ann, archived.id)).toBe(200);
  expect(await media(ann, locked.id)).toBe(410);
  expect(ids(await ben.client.json(annsPhotos()))).not.toEqual(
    expect.arrayContaining([ann.photos[2]]),
  );
  for (const id of ann.photos.slice(2, 5)) expect(await attempt(ben, withAnn, [id])).toBe(400);
});

it('ends with the partner sharing, for everyone but the owner', async () => {
  const message = await send(ben, withAnn, { assetIds: [ann.photos[5]!] });
  await sdk.removePartner({ id: ben.immichId }, raw(ann.immich.token));
  expect(await media(ben, message.photos[0].id)).toBe(410);
  expect(await ben.client.code('POST', `/media/${message.photos[0].id}/save`, {})).toBe(410);
  expect(await media(ann, message.photos[0].id)).toBe(200);
  expect((await ben.client.json('/library/partners')).people).toEqual([]);
  expect(await ben.client.status(annsPhotos())).toBe(400);
  expect(await ben.client.status(`/library/${ann.photos[5]}/thumbnail`)).toBe(404);
  expect(await attempt(ben, withAnn, [ann.photos[5]!])).toBe(400);
});

it('refuses photos in the trash, mine or not', async () => {
  // Ann can still open these herself, so Immich alone would not stop her.
  expect(await attempt(ann, withAnn, [ann.photos[4]!])).toBe(400);
  await sdk.deleteAssets({ assetBulkDeleteDto: { ids: ben.photos } }, raw(ben.immich.token));
  expect(await attempt(ben, withAnn, ben.photos)).toBe(400);
});
