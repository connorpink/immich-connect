import { Created, CreateGroupRequest } from '#lib/contracts.ts';
import { getDb } from '#lib/server/db/index.ts';
import { createGroup } from '#lib/server/groups.ts';
import { authenticated, readBody, reply } from '#lib/server/http.ts';

/** Creates a group. */
export const POST = authenticated(async (event, viewer) => {
  const input = await readBody(event, CreateGroupRequest);
  return reply(Created, { id: await createGroup(getDb(), viewer, input) }, 201);
});
