import { RenameGroupRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { renameGroup } from '#lib/server/groups.ts';
import { authenticated, noContent, readBody, uuidParam } from '#lib/server/http.ts';
import { changeLimiter } from '#lib/server/rate-limit.ts';

/** Renames a group. Limited per user. */
export const PATCH = authenticated(async (event, viewer) => {
  changeLimiter.check(viewer.userId);
  const { title } = await readBody(event, RenameGroupRequest);
  await renameGroup(getDb(), viewer, uuidParam(event, 'id'), title);
  return noContent();
});
