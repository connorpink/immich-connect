import { expect, it, vi } from 'vitest';
import type { LibraryPhoto } from '../../src/lib/contracts.ts';
import { wholeList } from '../../src/lib/whole-list.ts';

const photo = (id: number, ownerId = 'me') =>
  ({ id: String(id), ownerId, own: ownerId === 'me' }) as LibraryPhoto;
const photos = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => photo(from + index));
/** Hands out these pages one after another. */
const pages = (...all: LibraryPhoto[][]) =>
  vi.fn(async (cursor: string | null) => {
    const at = Number(cursor ?? 0);
    return { photos: all[at]!, nextCursor: at + 1 < all.length ? String(at + 1) : null };
  });

it('collects every page, without what was chosen before', async () => {
  const load = pages(photos(0, 3), [], photos(3, 2));
  const all = await wholeList(load, [photo(1)]);
  expect(all.photos.map(({ id }) => id)).toEqual(['0', '2', '3', '4']);
  expect(all).toMatchObject({ notSendable: 0, tooMany: false });
  expect(load).toHaveBeenCalledTimes(3);
});

it('counts photos of others, except those of the person in this chat', async () => {
  const load = pages([photo(1), photo(2, 'bob'), photo(3, 'carol')]);
  expect(await wholeList(load, [], 'bob')).toMatchObject({
    photos: [{ id: '1' }, { id: '2' }],
    notSendable: 1,
  });
  expect(await wholeList(load, [])).toMatchObject({ photos: [{ id: '1' }], notSendable: 2 });
});

it('stops at what fits in one message', async () => {
  const load = pages(photos(0, 500), photos(500, 500), photos(1000, 500));
  const all = await wholeList(load, [photo(9999)]);
  expect(all.photos).toHaveLength(499);
  expect(all.tooMany).toBe(true);
  expect(load).toHaveBeenCalledTimes(1);
});

it('does not complain about an album that fits exactly', async () => {
  const all = await wholeList(pages(photos(0, 500)), []);
  expect(all.photos).toHaveLength(500);
  expect(all.tooMany).toBe(false);
});
