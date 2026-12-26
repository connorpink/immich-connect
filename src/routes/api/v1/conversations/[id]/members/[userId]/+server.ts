import { getDb } from '#lib/server/db/index.ts';
import { removeMember } from '#lib/server/groups.ts';
import { authenticated, noContent, uuidParam } from '#lib/server/http.ts';
import { changeLimiter } from '#lib/server/rate-limit.ts';

/** Leaves a group, or removes someone else from it. Limited per user. */
export const DELETE = authenticated(async (event, viewer) => {
  changeLimiter.check(viewer.userId);
  await removeMember(getDb(), viewer, uuidParam(event, 'id'), uuidParam(event, 'userId'));
  return noContent();
});
