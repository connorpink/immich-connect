import { afterAll, beforeAll, expect, it } from 'vitest';
import { raw, sdk } from './helpers.ts';
import { createPerson, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let chat: string;

beforeAll(async () => {
  [ann, ben] = await Promise.all([createPerson('Ann', { photos: 4 }), createPerson('Ben')]);
  chat = (await ann.client.post('/conversations', { immichUserId: ben.immichId })).id;
});
afterAll(() => Promise.all([ann, ben].map((person) => person?.remove())));

const share = async (index: number, allowSave = true) =>
  send(ann, chat, { assetIds: [ann.photos[index]!], allowSave });
const save = (person: TestPerson, photoId: string, body: object = {}) =>
  person.client.post(`/media/${photoId}/save`, body);
const libraryOf = async (person: TestPerson) =>
  (await sdk.searchAssets({ metadataSearchDto: { size: 100 } }, raw(person.immich.token))).assets
    .items;

it('copies the untouched original into the album of the recipient', async () => {
  const message = await share(0);
  expect(message.canSave).toBe(true);
  const { id: albumId } = await ben.client.post('/library/albums', { name: 'From friends' });
  expect(await save(ben, message.photos[0].id, { albumId })).toEqual({ result: 'saved' });

  const [copy] = await libraryOf(ben);
  const original = await sdk.getAssetInfo({ id: ann.photos[0]! }, raw(ann.immich.token));
  expect(copy).toMatchObject({
    ownerId: ben.immichId,
    checksum: original.checksum,
    originalFileName: original.originalFileName,
    fileCreatedAt: original.fileCreatedAt,
  });
  const { photos } = await ben.client.json(`/library?albumId=${albumId}`);
  expect(photos).toMatchObject([{ id: copy!.id }]);

  // Again, now into another album: no second copy, but it is added there.
  const { id: second } = await ben.client.post('/library/albums', { name: 'Best' });
  expect(await save(ben, message.photos[0].id, { albumId: second })).toEqual({ result: 'already' });
  expect(await libraryOf(ben)).toHaveLength(1);
  expect((await ben.client.json(`/library?albumId=${second}`)).photos).toHaveLength(1);

  // The copy belongs to Ben, so it survives the message.
  expect(await ann.client.code('DELETE', `/messages/${message.id}`)).toBe(204);
  expect(await ben.client.code('POST', `/media/${message.photos[0].id}/save`, {})).toBe(410);
  expect(await libraryOf(ben)).toHaveLength(1);
});

it('is refused unless the sender allowed it', async () => {
  const before = (await libraryOf(ben)).length;
  const message = await share(1, false);
  expect(message.canSave).toBe(false);
  expect(await ben.client.code('POST', `/media/${message.photos[0].id}/save`, {})).toBe(403);
  expect(await libraryOf(ben)).toHaveLength(before);
  const links = await sdk.getAllSharedLinks({}, raw(ann.immich.token));
  const link = links.find(({ assets }) => assets.some(({ id }) => id === ann.photos[1]));
  expect(link).toMatchObject({ allowDownload: false, showMetadata: false });
});

it('leaves a copy in the trash alone and says so', async () => {
  const message = await share(2);
  await save(ben, message.photos[0].id);
  const original = await sdk.getAssetInfo({ id: ann.photos[2]! }, raw(ann.immich.token));
  const copy = (await libraryOf(ben)).find((asset) => asset.checksum === original.checksum)!;
  await sdk.deleteAssets({ assetBulkDeleteDto: { ids: [copy.id] } }, raw(ben.immich.token));
  expect(await save(ben, message.photos[0].id)).toEqual({ result: 'trashed' });
  const after = await sdk.getAssetInfo({ id: copy.id }, raw(ben.immich.token));
  expect(after.isTrashed).toBe(true);
});

it('cannot put anything into an album of someone else', async () => {
  const message = await share(3);
  const { id: albumId } = await ann.client.post('/library/albums', { name: 'Private' });
  const status = await ben.client.code('POST', `/media/${message.photos[0].id}/save`, { albumId });
  expect(status).toBe(400);
  expect((await ann.client.json(`/library?albumId=${albumId}`)).photos).toEqual([]);
});

it('makes no sense for your own photo', async () => {
  const message = await share(3);
  expect(await ann.client.code('POST', `/media/${message.photos[0].id}/save`, {})).toBe(400);
});

it('says when the storage of the recipient is full', async () => {
  const message = await share(3);
  await ben.setQuota(1);
  const response = await ben.client.request(`/api/v1/media/${message.photos[0].id}/save`, {
    method: 'POST',
    json: {},
  });
  expect(response.status).toBe(400);
  expect((await response.json()).error.message).toContain('storage may be full');
});
