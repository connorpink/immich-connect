import { MarkReadRequest } from '#lib/contracts.ts';
import { markRead } from '#lib/server/messages.ts';
import { getDb } from '#lib/server/db/index.ts';
import { authenticated, noContent, readBody, uuidParam } from '#lib/server/http.ts';

/** Marks messages as read, up to and including `seq`. */
export const POST = authenticated(async (event, viewer) => {
  const { seq } = await readBody(event, MarkReadRequest);
  await markRead(getDb(), viewer, uuidParam(event, 'id'), seq);
  return noContent();
});
