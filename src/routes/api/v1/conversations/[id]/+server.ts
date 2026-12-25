import { RenameGroupRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { renameGroup } from '#lib/server/groups.ts';
import { authenticated, noContent, readBody, uuidParam } from '#lib/server/http.ts';

/** Renames a group. */
export const PATCH = authenticated(async (event, viewer) => {
  const { title } = await readBody(event, RenameGroupRequest);
  await renameGroup(getDb(), viewer, uuidParam(event, 'id'), title);
  return noContent();
});
