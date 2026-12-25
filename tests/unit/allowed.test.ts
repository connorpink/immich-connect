import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as sdk from '@immich/sdk';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { restrictedFetch } from '../../src/lib/server/immich/v4/allowed.ts';

const id = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const received: string[] = [];
const server = createServer((request, response) => {
  received.push(`${request.method} ${request.url}`);
  response.setHeader('content-type', 'application/json').end('[]');
});
let baseUrl: string;
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => server.close());

it('stops everything that could lose data before it is sent', async () => {
  const options = { baseUrl, fetch: restrictedFetch(baseUrl) };
  const dangerous: Record<string, () => Promise<unknown>> = {
    deleteAssets: () =>
      sdk.deleteAssets({ assetBulkDeleteDto: { ids: [id], force: true } }, options),
    trashAssets: () => sdk.deleteAssets({ assetBulkDeleteDto: { ids: [id] } }, options),
    emptyTrash: () => sdk.emptyTrash(options),
    updateAssets: () => sdk.updateAssets({ assetBulkUpdateDto: { ids: [id] } }, options),
    updateAsset: () => sdk.updateAsset({ id, updateAssetDto: {} }, options),
    deleteAlbum: () => sdk.deleteAlbum({ id }, options),
    deletePerson: () =>
      sdk.deletePerson({ id, personDeleteDto: {} as sdk.PersonDeleteDto }, options),
    deleteUser: () => sdk.deleteUserAdmin({ id, userAdminDeleteDto: { force: true } }, options),
    deleteAllSessions: () => sdk.deleteAllSessions(options),
  };
  received.length = 0;
  for (const [name, run] of Object.entries(dangerous))
    await expect(run(), name).rejects.toThrow('not allowed');
  expect(received).toEqual([]);

  // Proves that the calls above were stopped by the list, not by something else.
  await sdk.getAllAlbums({}, options);
  expect(received).toEqual(['GET /api/albums']);
});

it('is not fooled by unusual addresses', async () => {
  const send = restrictedFetch(baseUrl);
  received.length = 0;
  for (const [method, url] of [
    ['DELETE', `${baseUrl}/shared-links/../assets`],
    ['DELETE', `${baseUrl}/shared-links/%2e%2e/assets`],
    ['DELETE', `${baseUrl}/shared-links/${id}/../../assets`],
    ['DELETE', `${baseUrl}/shared-links/${id}%2f..%2f..%2fassets`],
    ['DELETE', `${baseUrl}/albums/${id}`],
    ['delete', `${baseUrl}/assets`],
    ['PUT', `${baseUrl}/assets/${id}/original`],
    ['GET', `${baseUrl}/../metrics`],
    ['GET', 'http://example.invalid/api/albums'],
  ] as const)
    await expect(send(url, { method }), `${method} ${url}`).rejects.toThrow('not allowed');
  expect(received).toEqual([]);
});
