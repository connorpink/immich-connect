import { AddMembersRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { addMembers } from '#lib/server/groups.ts';
import { authenticated, noContent, readBody, uuidParam } from '#lib/server/http.ts';

/** Adds people to a group. */
export const POST = authenticated(async (event, viewer) => {
  const { immichUserIds } = await readBody(event, AddMembersRequest);
  await addMembers(getDb(), viewer, uuidParam(event, 'id'), immichUserIds);
  return noContent();
});
