/** Photos that were cropped or turned in Immich are shown, sent and saved that way. */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { raw, sdk } from './helpers.ts';
import { createPerson, send, type TestPerson } from './people.ts';

let ann: TestPerson, ben: TestPerson;
let photo: string;
let cropped: { width: number; height: number };

const bytes = async (response: Response) => {
  expect(response.status).toBe(200);
  return Buffer.from(await response.arrayBuffer()).toString('base64');
};
/** What Immich itself has, as Ann. */
const inImmich = async (size: string, edited: boolean) =>
  bytes(
    await fetch(
      `${raw('').baseUrl}/assets/${photo}/thumbnail?size=${size}&edited=${edited}`,
      raw(ann.immich.token),
    ),
  );
const seen = async (person: TestPerson, path: string) =>
  bytes(await person.client.request(`/api/v1${path}`));
const sizeOf = async (person: TestPerson, id: string) => {
  const { width, height } = await sdk.getAssetInfo({ id }, raw(person.immich.token));
  return { width, height };
};

beforeAll(async () => {
  [ann, ben] = await Promise.all([createPerson('Ann', { photos: 1 }), createPerson('Ben')]);
  photo = ann.photos[0]!;
  // Uploads are measured in the background.
  await vi.waitUntil(async () => (await sizeOf(ann, photo)).width, {
    timeout: 15_000,
    interval: 250,
  });
  const whole = await sizeOf(ann, photo);
  cropped = { width: Math.floor(whole.width! / 4), height: Math.floor(whole.height! / 2) };
  await sdk.editAsset(
    {
      id: photo,
      assetEditsCreateDto: {
        edits: [
          {
            action: sdk.AssetEditAction.Crop,
            parameters: { x: 0, y: 0, ...cropped },
          },
        ],
      },
    },
    raw(ann.immich.token),
  );
  for (const size of ['thumbnail', 'preview'])
    await vi.waitUntil(async () => (await inImmich(size, true)) !== (await inImmich(size, false)), {
      timeout: 20_000,
      interval: 250,
    });
});
afterAll(() => Promise.all([ann, ben].map((person) => person?.remove())));

it('shows the edited photo when choosing', async () => {
  expect(await seen(ann, `/library/${photo}/thumbnail`)).toBe(await inImmich('thumbnail', true));
});

it('sends, shows and saves the edited photo', async () => {
  const { id: chat } = await ann.client.post('/conversations', { immichUserId: ben.immichId });
  const message = await send(ann, chat, { assetIds: [photo], allowSave: true });
  expect(message.photos[0]).toMatchObject(cropped);
  const [{ id }] = message.photos;
  for (const person of [ann, ben])
    for (const size of ['thumbnail', 'preview'])
      expect(await seen(person, `/media/${id}/${size}`)).toBe(await inImmich(size, true));

  // What was cropped away stays with Ann.
  expect(await ben.client.post(`/media/${id}/save`)).toEqual({ result: 'saved' });
  const { assets } = await sdk.searchAssets(
    { metadataSearchDto: { size: 10 } },
    raw(ben.immich.token),
  );
  expect(assets.items).toHaveLength(1);
  await expect.poll(() => sizeOf(ben, assets.items[0]!.id), { timeout: 15_000 }).toEqual(cropped);
});

it('shows and saves the edited photo of a partner', async () => {
  await sdk.createPartner(
    { partnerCreateDto: { sharedWithId: ben.immichId } },
    raw(ann.immich.token),
  );
  expect(await seen(ben, `/library/${photo}/thumbnail`)).toBe(await inImmich('thumbnail', true));
  const { id: chat } = await ben.client.post('/conversations', { immichUserId: ann.immichId });
  const message = await send(ben, chat, { assetIds: [photo] });
  const [{ id }] = message.photos;
  for (const person of [ann, ben])
    expect(await seen(person, `/media/${id}/preview`)).toBe(await inImmich('preview', true));
  // The same file as before, so not a copy of the uncropped one.
  expect(await ben.client.post(`/media/${id}/save`)).toEqual({ result: 'already' });
});
