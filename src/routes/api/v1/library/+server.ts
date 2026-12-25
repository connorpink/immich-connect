import { z } from 'zod';
import { LibraryPage } from '#lib/contracts.ts';
import { authenticated, readQuery, reply } from '#lib/server/http.ts';
import { getImmich } from '#lib/server/immich/index.ts';

const Query = z
  .object({
    cursor: z.string().min(1).max(2000).optional(),
    limit: z.coerce.number().int().min(1).max(500).default(60),
    albumId: z.uuid().optional(),
    personId: z.uuid().optional(),
    partnerId: z.uuid().optional(),
    /** For albums, which otherwise show everyone's photos. Everything else is always mine. */
    mine: z.literal('true').optional(),
    before: z.iso.datetime().optional(),
  })
  .refine((q) => !q.partnerId || (!q.albumId && !q.personId), 'A partner has no albums or people');

/**
 * Photos to choose from: my own, those in an album, or those of a partner. Uses the viewer's own
 * Immich session, so Immich decides what they may see.
 */
export const GET = authenticated(async (event, viewer) => {
  const { partnerId, mine, ...query } = readQuery(event, Query);
  const immich = await getImmich();
  if (partnerId && partnerId !== viewer.immichUserId) {
    const page = await immich.listPartnerPhotos(viewer.immichToken, { partnerId, ...query });
    return reply(LibraryPage, {
      photos: page.photos.map((photo) => ({ ...photo, ownerId: partnerId, own: false })),
      nextCursor: page.nextCursor,
    });
  }
  const page = await immich.listAssets(viewer.immichToken, {
    ownerId: query.albumId && !mine ? undefined : viewer.immichUserId,
    ...query,
  });
  return reply(LibraryPage, {
    photos: page.assets.map((photo) => ({
      ...photo,
      own: photo.ownerId === viewer.immichUserId,
    })),
    nextCursor: page.nextCursor,
  });
});
