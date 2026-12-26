import { createHash } from 'node:crypto';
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

it('adds a photo of my own to an album, without a copy', async () => {
  // Also when nobody else may save it.
  const message = await share(3, false);
  const photo = message.photos[0].id;
  const before = await libraryOf(ann);
  const { id: albumId } = await ann.client.post('/library/albums', { name: 'Sent' });
  expect(await save(ann, photo, { albumId })).toEqual({ result: 'added' });
  expect(await save(ann, photo, { albumId })).toEqual({ result: 'added' });
  const { photos } = await ann.client.json(`/library?albumId=${albumId}`);
  expect(photos).toMatchObject([{ id: ann.photos[3] }]);
  expect(await libraryOf(ann)).toHaveLength(before.length);
  // Without an album there is nothing to do, and an album of someone else is refused.
  expect(await ann.client.code('POST', `/media/${photo}/save`, {})).toBe(400);
  const { id: bens } = await ben.client.post('/library/albums', { name: 'Not hers' });
  expect(await ann.client.code('POST', `/media/${photo}/save`, { albumId: bens })).toBe(400);
  expect((await ben.client.json(`/library?albumId=${bens}`)).photos).toEqual([]);
});

it('does not bring my own photo back from the trash', async () => {
  const message = await share(2);
  const ids = [ann.photos[2]!];
  await sdk.deleteAssets({ assetBulkDeleteDto: { ids } }, raw(ann.immich.token));
  const { id: albumId } = await ann.client.post('/library/albums', { name: 'Sent later' });
  expect(await save(ann, message.photos[0].id, { albumId })).toEqual({ result: 'trashed' });
  const { isTrashed } = await sdk.getAssetInfo({ id: ids[0]! }, raw(ann.immich.token));
  expect(isTrashed).toBe(true);
});

it('gives the sharp version only to those who may have the original', async () => {
  const load = async (person: TestPerson, photo: string, variant: string, accept = '*/*') => {
    const response = await person.client.request(`/api/v1/media/${photo}/${variant}`, {
      headers: { accept },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    return createHash('sha1')
      .update(Buffer.from(await response.arrayBuffer()))
      .digest('base64');
  };
  const { checksum } = await sdk.getAssetInfo({ id: ann.photos[0]! }, raw(ann.immich.token));
  const [open, closed] = [(await share(0)).photos[0].id, (await share(0, false)).photos[0].id];
  expect(await load(ben, open, 'full')).toBe(checksum);
  expect(await load(ann, open, 'full')).toBe(checksum);
  expect(await load(ann, closed, 'full')).toBe(checksum);
  // Ben gets no more than what the chat shows anyway.
  expect(await load(ben, closed, 'full')).toBe(await load(ben, closed, 'preview'));
  expect(await load(ben, closed, 'full')).not.toBe(checksum);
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
