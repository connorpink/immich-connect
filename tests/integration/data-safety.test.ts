/**
 * Connect must never lose or change anyone's photos. This uses every feature while recording what
 * Connect sends to Immich, then compares the libraries with how they were before.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { password, raw, sdk } from './helpers.ts';
import { createDatabase, startConnect, startProxy } from './instance.ts';
import { createPerson, media, send, type TestPerson } from './people.ts';

let proxy: Awaited<ReturnType<typeof startProxy>>;
let database: Awaited<ReturnType<typeof createDatabase>>;
let connect: Awaited<ReturnType<typeof startConnect>>;
let ann: TestPerson, ben: TestPerson;
const sent: string[] = [];

beforeAll(async () => {
  [proxy, database] = await Promise.all([startProxy(), createDatabase()]);
  proxy.fault = (request) => {
    const path = request.url!.split('?')[0]!.replace(/[0-9a-f-]{36}/g, '{id}');
    sent.push(`${request.method} ${path}`);
    return false;
  };
  connect = await startConnect({ immichUrl: proxy.url, databaseUrl: database.url });
  [ann, ben] = await Promise.all([
    createPerson('Ann', { photos: 4, client: connect.client() }),
    createPerson('Ben', { photos: 2, client: connect.client() }),
  ]);
});
afterAll(async () => {
  await connect?.stop();
  proxy?.close();
  await Promise.all([ann?.remove(), ben?.remove(), database?.drop()]);
});

/** Everything Immich knows about these photos, read directly instead of through Connect. */
async function photosOf(person: TestPerson) {
  const as = raw(person.immich.token);
  const assets = await Promise.all(person.photos.map((id) => sdk.getAssetInfo({ id }, as)));
  const { total } = await sdk.getAssetStatistics({ isTrashed: true }, as);
  return { assets, inTrash: total };
}
async function albumOf(person: TestPerson, albumId: string) {
  const { assets } = await sdk.searchAssets(
    { metadataSearchDto: { albumIds: [albumId] } },
    raw(person.immich.token),
  );
  return assets.items.map(({ id }) => id).sort();
}

it('leaves every photo exactly as it was', async () => {
  const as = raw(ann.immich.token);
  // An album of Ann's own, that Connect has no reason to touch.
  const family = await sdk.createAlbum(
    { createAlbumDto: { albumName: 'Family', assetIds: ann.photos } },
    as,
  );
  const before = { ann: await photosOf(ann), ben: await photosOf(ben) };

  const { id: direct } = await ann.client.post('/conversations', { immichUserId: ben.immichId });
  const { id: group } = await ann.client.post('/groups', {
    title: 'All',
    immichUserIds: [ben.immichId],
  });
  // Browsing
  for (const path of ['/library', '/library/albums', '/library/people', '/people'])
    await ann.client.json(path);
  await ann.client.json(`/library?albumId=${family.id}`);
  expect(await ann.client.code('GET', `/library/${ann.photos[0]}/thumbnail`)).toBe(200);
  // Handing over through the album, which is emptied by sending
  const { albumId } = await ann.client.post('/outbox');
  await sdk.addAssetsToAlbum({ id: albumId, bulkIdsDto: { ids: ann.photos } }, as);
  expect((await ann.client.json('/outbox')).photos).toHaveLength(4);
  const message = await send(ann, direct, { assetIds: ann.photos, allowSave: true });
  await expect.poll(async () => (await ann.client.json('/outbox')).photos).toEqual([]);
  // Viewing, saving, unsending
  expect(await media(ben, message.photos[0].id)).toBe(200);
  const album = await ben.client.post('/library/albums', { name: 'Saved' });
  const saving = await ben.client.post(`/media/${message.photos[0].id}/save`, {
    albumId: album.id,
  });
  expect(saving).toEqual({ result: 'saved' });
  expect(await media(ben, message.photos[0].id, 'full')).toBe(200);
  await ben.client.json(`/messages/${message.id}/reaction`, {
    method: 'PUT',
    json: { emoji: '👍' },
  });
  await send(ben, direct, { body: 'Thanks', replyTo: message.id });
  const kept = await ann.client.post('/library/albums', { name: 'Sent' });
  expect(
    await ann.client.post(`/media/${message.photos[0].id}/save`, { albumId: kept.id }),
  ).toEqual({ result: 'added' });
  expect(await ann.client.code('DELETE', `/messages/${message.id}`)).toBe(204);
  // Commenting on a partner's photo
  await sdk.createPartner({ partnerCreateDto: { sharedWithId: ben.immichId } }, as);
  expect((await ben.client.json('/library/partners')).people).toHaveLength(1);
  const { photos: hers } = await ben.client.json(`/library?partnerId=${ann.immichId}`);
  expect(hers).toHaveLength(4);
  const bens = await ben.client.post('/outbox');
  await sdk.addAssetsToAlbum(
    { id: bens.albumId, bulkIdsDto: { ids: [hers[0].id] } },
    raw(ben.immich.token),
  );
  expect((await ben.client.json('/outbox')).photos).toHaveLength(1);
  const comment = await send(ben, direct, { body: 'Lovely', assetIds: [hers[0].id] });
  expect((await ben.client.json('/outbox')).photos).toEqual([]);
  for (const person of [ann, ben]) expect(await media(person, comment.photos[0].id)).toBe(200);
  const copied = await ben.client.post(`/media/${comment.photos[0].id}/save`, {
    albumId: album.id,
  });
  expect(['saved', 'already']).toContain(copied.result);
  expect(await ben.client.code('DELETE', `/messages/${comment.id}`)).toBe(204);
  // An emptied group, a second login and a logout
  await send(ann, group, { assetIds: [ann.photos[1]!] });
  for (const person of [ben, ann]) {
    const { id } = await person.client.json('/me');
    expect(await person.client.code('DELETE', `/conversations/${group}/members/${id}`)).toBe(204);
  }
  const second = connect.client();
  await second.post('/auth/login', { email: ann.email, password });
  await second.post('/auth/logout').catch(() => {});

  expect({ ann: await photosOf(ann), ben: await photosOf(ben) }).toEqual(before);
  expect(await albumOf(ann, family.id)).toEqual([...ann.photos].sort());
  const mine = await sdk.getAllAlbums({}, as);
  expect(mine.map((item) => item.albumName).sort()).toEqual([
    'Family',
    'Send with Connect',
    'Sent',
  ]);

  // Checked against its own short list, not the one Connect uses, so that a mistake shows up.
  const changing = [...new Set(sent)].filter((line) => !line.startsWith('GET ')).sort();
  expect(changing).toEqual([
    'DELETE /api/albums/{id}/assets',
    'DELETE /api/shared-links/{id}',
    'POST /api/albums',
    'POST /api/assets',
    'POST /api/auth/login',
    'POST /api/auth/logout',
    'POST /api/search/metadata',
    'POST /api/shared-links',
    'POST /api/sync/stream',
    'PUT /api/albums/{id}/assets',
  ]);
});
