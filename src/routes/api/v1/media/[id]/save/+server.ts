import { SavePhotoRequest, SavePhotoResult } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, readBody, reply, uuidParam } from '#lib/server/http.ts';
import { savePhoto } from '#lib/server/media.ts';
import { saveLimiter } from '#lib/server/rate-limit.ts';

/** Copies a photo from a message into my own Immich library, or adds my own to an album. */
export const POST = authenticated(async (event, viewer) => {
  saveLimiter.check(viewer.userId);
  const { albumId } = await readBody(event, SavePhotoRequest);
  const result = await savePhoto(getDb(), viewer, uuidParam(event, 'id'), albumId);
  return reply(SavePhotoResult, { result });
});
