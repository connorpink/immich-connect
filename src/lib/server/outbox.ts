import type { Outbox } from '#lib/contracts.ts';
import { MAX_PHOTOS_PER_MESSAGE } from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import { ExpiringMap } from './expiring-map.ts';
import type { Viewer } from './identity.ts';
import { getImmich, ImmichError, type ImmichAsset } from './immich/index.ts';
import { describeError, log } from './log.ts';

/**
 * Lets people choose photos in the Immich app: whatever they add to this album waits in Connect to
 * be sent. See ADR 0006.
 */
const ALBUM_NAME = 'Send with Connect';
const DESCRIPTION =
  'Photos added here are ready to send in Immich Connect. Sending takes them out of this album, not out of your library.';

/** Sorting stays exact up to here. */
const MAX_WAITING = 5000;

const notReady: Outbox = {
  albumName: ALBUM_NAME,
  ready: false,
  albumId: null,
  photos: [],
  hasMore: false,
};

/** The album this user has set up, or null. */
async function albumOf(db: Db, viewer: Viewer) {
  const { outbox_album_id } = await db
    .selectFrom('users')
    .select('outbox_album_id')
    .where('id', '=', viewer.userId)
    .executeTakeFirstOrThrow();
  return outbox_album_id;
}

const remember = (db: Db, viewer: Viewer, albumId: string | null) =>
  db
    .updateTable('users')
    .set({ outbox_album_id: albumId })
    .where('id', '=', viewer.userId)
    .execute();

/**
 * What is waiting to be sent, latest added first. Photos of other people are included; they can be
 * sent only to their owner (ADR 0009).
 */
export async function readOutbox(db: Db, viewer: Viewer): Promise<Outbox> {
  const albumId = await albumOf(db, viewer);
  if (!albumId) return notReady;
  try {
    const immich = await getImmich();
    const photos: ImmichAsset[] = [];
    let cursor: string | undefined;
    // Immich sorts by photo date only, so everything is needed to find the latest additions.
    do {
      const page = await immich.listAssets(viewer.immichToken, {
        albumId,
        limit: 1000,
        cursor,
      });
      photos.push(...page.assets);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && photos.length < MAX_WAITING);
    const sorted = newestAddedFirst(photos, await additions(viewer, albumId, photos));
    return {
      ...notReady,
      ready: true,
      albumId,
      photos: sorted.slice(0, MAX_PHOTOS_PER_MESSAGE).map((photo) => ({
        ...photo,
        own: photo.ownerId === viewer.immichUserId,
      })),
      hasMore: sorted.length > MAX_PHOTOS_PER_MESSAGE || cursor !== undefined,
    };
  } catch (error) {
    // The album was deleted in Immich, which is a fine way to turn this off.
    if (!(error instanceof ImmichError) || error.reason !== 'rejected') throw error;
    await remember(db, viewer, null);
    return notReady;
  }
}

const knownAdditions = new ExpiringMap<Map<string, number>>(24 * 3_600_000);

/** Asks Immich only when there is something new, because its answer covers all albums. */
async function additions(viewer: Viewer, albumId: string, photos: ImmichAsset[]) {
  const known = knownAdditions.get(albumId);
  if (photos.length < 2) {
    // Forgetting here means a photo that is taken out and added again counts as new.
    knownAdditions.delete(albumId);
    return new Map<string, number>();
  }
  if (known && known.size === photos.length && photos.every((photo) => known.has(photo.id)))
    return known;
  try {
    const all = await (await getImmich()).readAlbumAdditions(viewer.immichToken, albumId);
    const now = Date.now();
    const mine = new Map(photos.map(({ id }) => [id, all.get(id) ?? now]));
    knownAdditions.set(albumId, mine);
    return mine;
  } catch (error) {
    log.warn('sorting waiting photos by photo date instead', { reason: describeError(error) });
    return new Map<string, number>();
  }
}

const SAME_BATCH_MS = 1000;

/** Photos added together keep their own order: newest photo first, as they come from Immich. */
export function newestAddedFirst<T extends { id: string }>(
  photos: T[],
  addedAt: Map<string, number>,
): T[] {
  const time = (photo: T) => addedAt.get(photo.id) ?? 0;
  const batches: T[][] = [];
  let previous: number | undefined;
  for (const photo of [...photos].sort((a, b) => time(b) - time(a))) {
    if (previous === undefined || previous - time(photo) > SAME_BATCH_MS) batches.push([]);
    batches.at(-1)!.push(photo);
    previous = time(photo);
  }
  const position = new Map(photos.map((photo, index) => [photo.id, index]));
  return batches.flatMap((batch) =>
    batch.sort((a, b) => position.get(a.id)! - position.get(b.id)!),
  );
}

/** Only when asked: Connect does not add things to someone's library on its own. */
export async function setUpOutbox(db: Db, viewer: Viewer): Promise<Outbox> {
  const immich = await getImmich();
  // One left from an earlier setup is used again.
  const albumId =
    (await immich.findOwnAlbum(viewer.immichToken, ALBUM_NAME)) ??
    (await immich.createAlbum(viewer.immichToken, ALBUM_NAME, DESCRIPTION));
  await remember(db, viewer, albumId);
  return readOutbox(db, viewer);
}

/** Takes photos out of the album. They stay in the library of their owner. */
export async function removeFromOutbox(db: Db, viewer: Viewer, assetIds: string[]) {
  const albumId = await albumOf(db, viewer);
  if (!albumId) return;
  try {
    await (await getImmich()).removeFromAlbum(viewer.immichToken, albumId, assetIds);
  } catch (error) {
    // The message is already sent, so this must not look like a failure to send.
    log.warn('sent photos stay in the outbox album', { reason: describeError(error) });
  }
}

/** For leaving this album out of the album list. */
export const isOutbox = async (db: Db, viewer: Viewer) => {
  const albumId = await albumOf(db, viewer);
  return (id: string) => id === albumId;
};
