import { AlbumList, Created, CreateAlbumRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';
import { isOutbox } from '#lib/server/outbox.ts';

export const GET = authenticated(async (_event, viewer) => {
  const [albums, isOutboxId] = await Promise.all([
    getImmich().then((immich) => immich.listAlbums(viewer.immichToken)),
    isOutbox(getDb(), viewer),
  ]);
  return reply(AlbumList, {
    albums: albums
      .filter((album) => !isOutboxId(album.id))
      .map(({ ownerId, ...album }) => ({ ...album, own: ownerId === viewer.immichUserId })),
  });
});

export const POST = authenticated(async (event, viewer) => {
  const { name } = await readBody(event, CreateAlbumRequest);
  return reply(
    Created,
    { id: await (await getImmich()).createAlbum(viewer.immichToken, name) },
    201,
  );
});
