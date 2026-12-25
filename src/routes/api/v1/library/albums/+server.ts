import { AlbumList } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';
import { isOutbox } from '#lib/server/outbox.ts';

export const GET = authenticated(async (_event, viewer) => {
  const [albums, isOutboxId] = await Promise.all([
    getImmich().then((immich) => immich.listAlbums(viewer.immichToken)),
    isOutbox(getDb(), viewer),
  ]);
  return reply(AlbumList, {
    albums: albums.filter((album) => album.count > 0 && !isOutboxId(album.id)),
  });
});
