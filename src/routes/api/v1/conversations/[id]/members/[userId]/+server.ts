import { getDb } from '#lib/server/db/index.ts';
import { removeMember } from '#lib/server/groups.ts';
import { authenticated, noContent, uuidParam } from '#lib/server/http.ts';

/** Leaves a group, or removes someone else from it. */
export const DELETE = authenticated(async (event, viewer) => {
  await removeMember(getDb(), viewer, uuidParam(event, 'id'), uuidParam(event, 'userId'));
  return noContent();
});
