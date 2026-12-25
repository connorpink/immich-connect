import type { Outbox } from '#lib/contracts.ts';
import { MAX_PHOTOS_PER_MESSAGE } from '#lib/contracts.ts';
import type { Db } from './db/index.ts';
import type { Viewer } from './identity.ts';
import { getImmich, ImmichError } from './immich/index.ts';
import { describeError, log } from './log.ts';

/**
 * Lets people choose photos in the Immich app: whatever they add to this album waits in Connect to
 * be sent. See ADR 0006.
 */
const ALBUM_NAME = 'Send with Connect';
const DESCRIPTION =
  'Photos added here are ready to send in Immich Connect. Sending takes them out of this album, not out of your library.';

const notReady: Outbox = {
  albumName: ALBUM_NAME,
  ready: false,
  albumId: null,
  photos: [],
  skipped: 0,
  hasMore: false,
};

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

export async function readOutbox(db: Db, viewer: Viewer): Promise<Outbox> {
  const albumId = await albumOf(db, viewer);
  if (!albumId) return notReady;
  try {
    const page = await (
      await getImmich()
    ).listMyAssets(viewer.immichToken, {
      ownerId: viewer.immichUserId,
      albumId,
      limit: MAX_PHOTOS_PER_MESSAGE,
    });
    return {
      ...notReady,
      ready: true,
      albumId,
      photos: page.assets,
      skipped: page.skipped,
      hasMore: page.nextCursor !== null,
    };
  } catch (error) {
    // The album was deleted in Immich, which is a fine way to turn this off.
    if (!(error instanceof ImmichError) || error.reason !== 'rejected') throw error;
    await remember(db, viewer, null);
    return notReady;
  }
}

/** Only when asked: Connect does not add things to someone's library on its own. */
export async function setUpOutbox(db: Db, viewer: Viewer): Promise<Outbox> {
  const immich = await getImmich();
  await remember(db, viewer, await immich.createAlbum(viewer.immichToken, ALBUM_NAME, DESCRIPTION));
  return readOutbox(db, viewer);
}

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

export const isOutbox = async (db: Db, viewer: Viewer) => {
  const albumId = await albumOf(db, viewer);
  return (id: string) => id === albumId;
};
