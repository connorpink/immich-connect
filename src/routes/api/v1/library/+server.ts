import { z } from 'zod';
import { LibraryPage } from '#lib/contracts.ts';
import { authenticated, readQuery, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';

const Query = z.object({
  cursor: z.string().min(1).max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(60),
  albumId: z.uuid().optional(),
  personId: z.uuid().optional(),
  before: z.iso.datetime().optional(),
});

export const GET = authenticated(async (event, viewer) => {
  const query = readQuery(event, Query);
  const page = await (
    await getImmich()
  ).listMyAssets(viewer.immichToken, { ownerId: viewer.immichUserId, ...query });
  return reply(LibraryPage, { photos: page.assets, nextCursor: page.nextCursor });
});
